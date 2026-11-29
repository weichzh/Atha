//! The shelf's flat, atomic group projection. Edition identity remains outside it.

use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::Read,
    path::Path,
};

use serde::{Deserialize, Serialize};

use super::library::{LibraryError, valid_id};
use crate::is_reparse_point;

pub(crate) const SHELF_GROUPS_FILE: &str = "ShelfGroups.v1";
pub(crate) const MAX_SHELF_GROUPS_BYTES: u64 = 4 * 1024 * 1024;
const MAX_GROUPS: usize = 256;
const MAX_MEMBERS: usize = 20_000;
const MAX_NAME_CHARS: usize = 60;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ShelfGroup {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ShelfRegistration {
    pub id: String,
    pub registration: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ShelfGroupMember {
    pub id: String,
    pub registration: String,
    pub group_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields, rename_all = "camelCase")]
pub enum ShelfGroupChange {
    Create {
        name: String,
    },
    CreateAndMove {
        name: String,
        books: Vec<ShelfRegistration>,
    },
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    Move {
        #[serde(rename = "groupId")]
        group_id: Option<String>,
        books: Vec<ShelfRegistration>,
    },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ShelfGroups {
    schema: u8,
    pub groups: Vec<ShelfGroup>,
    pub members: Vec<ShelfGroupMember>,
}

impl Default for ShelfGroups {
    fn default() -> Self {
        Self {
            schema: 1,
            groups: Vec::new(),
            members: Vec::new(),
        }
    }
}

impl ShelfGroups {
    pub(super) fn read(path: &Path) -> Result<Self, LibraryError> {
        let metadata = match fs::symlink_metadata(path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Self::default());
            }
            Err(_) => return Err(LibraryError::ReadFailed),
        };
        if !metadata.is_file()
            || is_reparse_point(&metadata)
            || metadata.len() > MAX_SHELF_GROUPS_BYTES
        {
            return Err(LibraryError::CorruptRecord);
        }
        let mut bytes = Vec::new();
        File::open(path)
            .and_then(|file| {
                file.take(MAX_SHELF_GROUPS_BYTES + 1)
                    .read_to_end(&mut bytes)
            })
            .map_err(|_| LibraryError::ReadFailed)?;
        if bytes.len() as u64 != metadata.len() {
            return Err(LibraryError::CorruptRecord);
        }
        let state: Self =
            serde_json::from_slice(&bytes).map_err(|_| LibraryError::CorruptRecord)?;
        state.validate()?;
        Ok(state)
    }

    fn validate(&self) -> Result<(), LibraryError> {
        let mut ids = HashSet::new();
        let mut names = HashSet::new();
        let mut books = HashSet::new();
        if self.schema != 1
            || self.groups.len() > MAX_GROUPS
            || self.members.len() > MAX_MEMBERS
            || self.groups.iter().any(|group| {
                !token(&group.id)
                    || !valid_name(&group.name)
                    || !ids.insert(group.id.as_str())
                    || !names.insert(group.name.as_str())
            })
            || self.members.iter().any(|member| {
                !valid_id(&member.id)
                    || !valid_registration(&member.registration)
                    || !ids.contains(member.group_id.as_str())
                    || !books.insert(member.id.as_str())
            })
        {
            return Err(LibraryError::CorruptRecord);
        }
        Ok(())
    }

    pub(super) fn retain_current(&mut self, registrations: &HashMap<&str, String>) {
        self.members
            .retain(|member| registrations.get(member.id.as_str()) == Some(&member.registration));
    }

    pub(super) fn apply(
        &mut self,
        change: ShelfGroupChange,
        registrations: &HashMap<&str, String>,
    ) -> Result<(), LibraryError> {
        match change {
            ShelfGroupChange::Create { name } => {
                let group = self.new_group(name)?;
                self.groups.push(group);
            }
            ShelfGroupChange::CreateAndMove { name, books } => {
                let group = self.new_group(name)?;
                self.assign_books(Some(group.id.clone()), books, registrations)?;
                self.groups.push(group);
            }
            ShelfGroupChange::Rename { id, name } => {
                let index = self.group_index(&id)?;
                self.groups[index].name = self.checked_name(name, Some(&id))?;
            }
            ShelfGroupChange::Delete { id } => {
                let index = self.group_index(&id)?;
                self.groups.remove(index);
                self.members.retain(|member| member.group_id != id);
            }
            ShelfGroupChange::Move { group_id, books } => {
                if let Some(id) = &group_id {
                    self.group_index(id)?;
                }
                self.assign_books(group_id, books, registrations)?;
            }
        }
        Ok(())
    }

    fn new_group(&self, name: String) -> Result<ShelfGroup, LibraryError> {
        let name = self.checked_name(name, None)?;
        if self.groups.len() == MAX_GROUPS {
            return Err(LibraryError::InvalidShelfGroup);
        }
        let id = new_token()?;
        if self.groups.iter().any(|group| group.id == id) {
            return Err(LibraryError::WriteFailed);
        }
        Ok(ShelfGroup { id, name })
    }

    fn assign_books(
        &mut self,
        group_id: Option<String>,
        books: Vec<ShelfRegistration>,
        registrations: &HashMap<&str, String>,
    ) -> Result<(), LibraryError> {
        if books.is_empty() || books.len() > MAX_MEMBERS {
            return Err(LibraryError::InvalidShelfGroup);
        }
        let mut seen = HashSet::with_capacity(books.len());
        for book in &books {
            if !seen.insert(book.id.as_str()) {
                return Err(LibraryError::InvalidShelfGroup);
            }
            if registrations.get(book.id.as_str()) != Some(&book.registration) {
                return Err(LibraryError::StaleShelfRegistration);
            }
        }
        if group_id.is_some()
            && books.len()
                + self
                    .members
                    .iter()
                    .filter(|member| !seen.contains(member.id.as_str()))
                    .count()
                > MAX_MEMBERS
        {
            return Err(LibraryError::InvalidShelfGroup);
        }
        self.members
            .retain(|member| !seen.contains(member.id.as_str()));
        if let Some(group_id) = group_id {
            self.members
                .extend(books.into_iter().map(|book| ShelfGroupMember {
                    id: book.id,
                    registration: book.registration,
                    group_id: group_id.clone(),
                }));
            self.members.sort_unstable_by(|a, b| a.id.cmp(&b.id));
        }
        Ok(())
    }

    fn group_index(&self, id: &str) -> Result<usize, LibraryError> {
        self.groups
            .iter()
            .position(|group| group.id == id)
            .ok_or(LibraryError::InvalidShelfGroup)
    }

    fn checked_name(&self, name: String, except: Option<&str>) -> Result<String, LibraryError> {
        let name = name.trim();
        if !valid_name(name)
            || self
                .groups
                .iter()
                .any(|group| Some(group.id.as_str()) != except && group.name == name)
        {
            return Err(LibraryError::InvalidShelfGroup);
        }
        Ok(name.into())
    }
}

fn valid_name(value: &str) -> bool {
    !value.is_empty()
        && value.trim() == value
        && value.chars().count() <= MAX_NAME_CHARS
        && !value.chars().any(char::is_control)
}

pub(super) fn token(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn valid_registration(value: &str) -> bool {
    token(value)
        || value.strip_prefix("legacy:").is_some_and(|value| {
            value
                .parse::<u64>()
                .is_ok_and(|parsed| parsed > 0 && parsed.to_string() == value)
        })
}

pub(super) fn new_token() -> Result<String, LibraryError> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| LibraryError::WriteFailed)?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}
