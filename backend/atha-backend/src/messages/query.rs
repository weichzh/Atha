use rusqlite::{Connection, params};

use super::{
    model::*,
    store::MessageStore,
    util::{decode_hex, encode_hex},
};

impl MessageStore {
    pub fn root_index(
        &self,
        edition_id: &str,
        section: Option<&str>,
    ) -> Result<Vec<RootIndexEntry>, MessageError> {
        let edition = decode_hex::<32>(edition_id)?;
        let connection = self.connect()?;
        let mut statement = connection.prepare(
            "SELECT lower(hex(m.id)), lower(hex(c.id)), lower(hex(m.current_revision_id)),
                    lower(hex(a.id)), a.section_id, a.current_locator_json,
                    CASE WHEN ?2 IS NULL THEN '' ELSE a.selected_text END, r.kind = 'text', c.updated_at_ms
             FROM conversation c
             JOIN message m ON m.id = c.root_message_id AND m.conversation_id = c.id
             JOIN message_revision r ON r.id = m.current_revision_id
             JOIN source_anchor a ON a.id = m.current_source_anchor_id
             WHERE c.edition_id = ?1 AND m.deleted_at_ms IS NULL AND (?2 IS NULL OR a.section_id = ?2)
             ORDER BY c.updated_at_ms DESC, m.id"
        ).map_err(|_| MessageError::Database)?;
        statement
            .query_map(params![edition, section], |row| {
                Ok(RootIndexEntry {
                    id: row.get(0)?,
                    conversation_id: row.get(1)?,
                    revision_id: row.get(2)?,
                    source_id: row.get(3)?,
                    section: row.get(4)?,
                    canonical_locator: row.get(5)?,
                    selected_text: row.get(6)?,
                    note: row.get(7)?,
                    updated_at: row.get(8)?,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    pub fn message_conversation_id(
        &self,
        edition_id: &str,
        message_id: &str,
    ) -> Result<String, MessageError> {
        let edition = decode_hex::<32>(edition_id)?;
        let id = decode_hex::<16>(message_id)?;
        self.connect()?.query_row(
            "SELECT lower(hex(c.id)) FROM message m JOIN conversation c ON c.id = m.conversation_id
             JOIN message root ON root.id = c.root_message_id
             WHERE m.id = ?1 AND c.edition_id = ?2 AND m.deleted_at_ms IS NULL AND root.deleted_at_ms IS NULL",
             params![id, edition], |row| row.get(0)
        ).map_err(|_| MessageError::UnknownMessage)
    }

    pub fn trash(&self, edition_id: &str) -> Result<Vec<DeletedMessage>, MessageError> {
        let edition = decode_hex::<32>(edition_id)?;
        let connection = self.connect()?;
        let mut statement = connection.prepare(
            "SELECT lower(hex(m.id)), lower(hex(m.current_revision_id)), m.deleted_at_ms, m.id = root.id,
                    substr(coalesce(nullif(r.plain_text, ''), a.selected_text, ''), 1, 100)
             FROM conversation c JOIN message m ON m.conversation_id = c.id
             JOIN message root ON root.id = c.root_message_id
             JOIN message_revision r ON r.id = m.current_revision_id
             JOIN source_anchor a ON a.id = root.current_source_anchor_id
             WHERE c.edition_id = ?1 AND m.deleted_at_ms IS NOT NULL AND (root.deleted_at_ms IS NULL OR m.id = root.id)
             ORDER BY m.deleted_at_ms DESC, m.id"
        ).map_err(|_| MessageError::Database)?;
        statement
            .query_map(params![edition], |row| {
                Ok(DeletedMessage {
                    id: row.get(0)?,
                    revision_id: row.get(1)?,
                    deleted_at: row.get(2)?,
                    root: row.get(3)?,
                    preview: row.get(4)?,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    pub fn roots(
        &self,
        edition_id: &str,
        section: Option<&str>,
    ) -> Result<Vec<RootMessageView>, MessageError> {
        self.read_roots(edition_id, section, 0, 1000)
    }

    pub fn roots_page(
        &self,
        edition_id: &str,
        section: Option<&str>,
        offset: u32,
    ) -> Result<Vec<RootMessageView>, MessageError> {
        self.read_roots(edition_id, section, offset, 100)
    }

    fn read_roots(
        &self,
        edition_id: &str,
        section: Option<&str>,
        offset: u32,
        limit: u32,
    ) -> Result<Vec<RootMessageView>, MessageError> {
        let edition = decode_hex::<32>(edition_id)?;
        if section.is_some_and(|value| value.is_empty() || value.len() > 256) {
            return Err(MessageError::InvalidInput);
        }
        let connection = self.connect()?;
        let mut statement = connection
            .prepare(
                "SELECT c.id, m.id, r.id, r.kind, r.plain_text,
                        a.id, a.original_locator_json, a.current_locator_json, a.section_id,
                        a.selected_text, a.prefix_text, a.suffix_text, a.content_hash,
                        COALESCE((
                            SELECT latest_revision.plain_text
                            FROM message latest
                            JOIN message_revision latest_revision
                              ON latest_revision.id = latest.current_revision_id
                             AND latest_revision.message_id = latest.id
                            WHERE latest.conversation_id = c.id
                              AND latest.deleted_at_ms IS NULL
                            ORDER BY latest.ordinal DESC
                            LIMIT 1
                        ), ''),
                        c.updated_at_ms
                 FROM conversation c
                 JOIN message m ON m.id = c.root_message_id AND m.conversation_id = c.id
                 JOIN message_revision r ON r.id = m.current_revision_id AND r.message_id = m.id
                 JOIN source_anchor a ON a.id = m.current_source_anchor_id AND a.message_id = m.id
                 WHERE c.edition_id = ?1 AND m.deleted_at_ms IS NULL
                   AND (?2 IS NULL OR a.section_id = ?2)
                 ORDER BY c.updated_at_ms DESC, m.id LIMIT ?4 OFFSET ?3",
            )
            .map_err(|_| MessageError::Database)?;
        statement
            .query_map(params![edition, section, offset, limit], |row| {
                let conversation: Vec<u8> = row.get(0)?;
                let message: Vec<u8> = row.get(1)?;
                let revision: Vec<u8> = row.get(2)?;
                let source: Vec<u8> = row.get(5)?;
                let content_hash: Vec<u8> = row.get(12)?;
                Ok(RootMessageView {
                    conversation_id: encode_hex(&conversation),
                    message_id: encode_hex(&message),
                    revision_id: encode_hex(&revision),
                    kind: row.get(3)?,
                    text: row.get(4)?,
                    latest_text: row.get(13)?,
                    source: MessageSourceView {
                        id: encode_hex(&source),
                        original_locator: row.get(6)?,
                        canonical_locator: row.get(7)?,
                        section: row.get(8)?,
                        selected_text: row.get(9)?,
                        prefix_text: row.get(10)?,
                        suffix_text: row.get(11)?,
                        content_hash: encode_hex(&content_hash),
                    },
                    updated_at: row.get(14)?,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    pub fn conversation(&self, id: &str) -> Result<ConversationView, MessageError> {
        let connection = self.connect()?;
        self.conversation_from_connection(&connection, id)
    }

    pub fn conversations(
        &self,
        edition_id: &str,
        section: Option<&str>,
    ) -> Result<Vec<ConversationView>, MessageError> {
        let edition = decode_hex::<32>(edition_id)?;
        if section.is_some_and(|value| value.is_empty() || value.len() > 256) {
            return Err(MessageError::InvalidInput);
        }
        let connection = self.connect()?;
        let mut statement = connection
            .prepare(
                "SELECT c.id
                 FROM conversation c
                 JOIN message root ON root.id = c.root_message_id AND root.conversation_id = c.id
                 JOIN source_anchor anchor ON anchor.id = root.current_source_anchor_id
                 WHERE c.edition_id = ?1 AND root.deleted_at_ms IS NULL
                   AND (?2 IS NULL OR anchor.section_id = ?2)
                 ORDER BY c.created_at_ms, c.id",
            )
            .map_err(|_| MessageError::Database)?;
        let ids = statement
            .query_map(params![edition, section], |row| row.get::<_, Vec<u8>>(0))
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)?;
        drop(statement);
        // ponytail: one local conversation load per root; batch SQL when a large-book feed measures slow.
        ids.into_iter()
            .map(|id| self.conversation_from_connection(&connection, &encode_hex(&id)))
            .collect()
    }

    fn conversation_from_connection(
        &self,
        connection: &Connection,
        id: &str,
    ) -> Result<ConversationView, MessageError> {
        let conversation_id = decode_hex::<16>(id)?;
        let edition_id: Vec<u8> = connection
            .query_row(
                "SELECT edition_id FROM conversation WHERE id = ?1",
                params![conversation_id],
                |row| row.get(0),
            )
            .map_err(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => MessageError::UnknownConversation,
                _ => MessageError::Database,
            })?;
        let mut statement = connection
            .prepare(
                "SELECT m.id, r.id, r.kind, r.plain_text, r.content_json, m.reply_to_message_id, a.id, a.original_locator_json, a.current_locator_json, a.section_id, a.selected_text, a.prefix_text, a.suffix_text, a.content_hash, m.created_at_ms, m.updated_at_ms, m.deleted_at_ms
                 FROM message m
                 JOIN message_revision r ON r.id = m.current_revision_id AND r.message_id = m.id
                 LEFT JOIN source_anchor a ON a.id = m.current_source_anchor_id AND a.message_id = m.id
                 WHERE m.conversation_id = ?1
                 ORDER BY m.ordinal",
            )
            .map_err(|_| MessageError::Database)?;
        let mut messages = statement
            .query_map(params![conversation_id], |row| {
                let message_id: Vec<u8> = row.get(0)?;
                let revision_id: Vec<u8> = row.get(1)?;
                let reply_to: Option<Vec<u8>> = row.get(5)?;
                let source_id: Option<Vec<u8>> = row.get(6)?;
                let content_hash: Option<Vec<u8>> = row.get(13)?;
                let deleted = row.get::<_, Option<i64>>(16)?.is_some();
                Ok(MessageView {
                    id: encode_hex(&message_id),
                    revision_id: encode_hex(&revision_id),
                    kind: if deleted {
                        "deleted".into()
                    } else {
                        row.get(2)?
                    },
                    text: if deleted { String::new() } else { row.get(3)? },
                    content_json: if deleted { String::new() } else { row.get(4)? },
                    reply_to_message_id: reply_to.as_deref().map(encode_hex),
                    reference_ids: Vec::new(),
                    reference_previews: Vec::new(),
                    source: (!deleted).then_some(source_id).flatten().map(|source_id| {
                        MessageSourceView {
                            id: encode_hex(&source_id),
                            original_locator: row.get(7).unwrap_or_default(),
                            canonical_locator: row.get(8).unwrap_or_default(),
                            section: row.get(9).unwrap_or_default(),
                            selected_text: row.get(10).unwrap_or_default(),
                            prefix_text: row.get(11).unwrap_or_default(),
                            suffix_text: row.get(12).unwrap_or_default(),
                            content_hash: content_hash
                                .as_deref()
                                .map_or_else(String::new, encode_hex),
                        }
                    }),
                    deleted,
                    created_at: row.get(14)?,
                    updated_at: row.get(15)?,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)?;
        drop(statement);
        let mut references = reference_previews(connection, &conversation_id)?;
        for message in &mut messages {
            message.reference_previews = references.remove(&message.id).unwrap_or_default();
            message.reference_ids = message
                .reference_previews
                .iter()
                .map(|preview| preview.id.clone())
                .collect();
        }
        Ok(ConversationView {
            id: id.to_owned(),
            edition_id: encode_hex(&edition_id),
            messages,
        })
    }

    pub fn message_links(
        &self,
        edition_id: &str,
        message_id: &str,
        offset: u32,
    ) -> Result<Vec<MessageLink>, MessageError> {
        let edition = decode_hex::<32>(edition_id)?;
        let id = decode_hex::<16>(message_id)?;
        let connection = self.connect()?;
        let mut statement = connection.prepare(
            "WITH edges(id, incoming, reply) AS (
              SELECT target_message_id, 0, 0 FROM message_reference WHERE source_message_id = ?1
              UNION ALL SELECT source_message_id, 1, 0 FROM message_reference WHERE target_message_id = ?1
              UNION ALL SELECT reply_to_message_id, 0, 1 FROM message WHERE id = ?1
              UNION ALL SELECT id, 1, 1 FROM message WHERE reply_to_message_id = ?1
            )
            SELECT lower(hex(m.id)), edges.incoming, edges.reply,
                   substr(coalesce(nullif(r.plain_text,''), a.selected_text), 1, 120), m.updated_at_ms
            FROM edges JOIN message m ON m.id = edges.id
            JOIN conversation c ON c.id = m.conversation_id
            JOIN message root ON root.id = c.root_message_id
            JOIN source_anchor a ON a.id = root.current_source_anchor_id
            JOIN message_revision r ON r.id = m.current_revision_id
            WHERE c.edition_id = ?2 AND m.deleted_at_ms IS NULL AND root.deleted_at_ms IS NULL
              AND EXISTS (SELECT 1 FROM message origin JOIN conversation oc ON oc.id = origin.conversation_id
                  JOIN message parent ON parent.id = oc.root_message_id WHERE origin.id = ?1
                  AND oc.edition_id = ?2 AND origin.deleted_at_ms IS NULL AND parent.deleted_at_ms IS NULL)
            ORDER BY edges.incoming, m.updated_at_ms DESC, m.id LIMIT 100 OFFSET ?3"
        ).map_err(|_| MessageError::Database)?;
        statement
            .query_map(params![id, edition, offset], |row| {
                Ok(MessageLink {
                    id: row.get(0)?,
                    incoming: row.get(1)?,
                    reply: row.get(2)?,
                    preview: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    pub fn relationships(&self, message_id: &str) -> Result<MessageRelationships, MessageError> {
        let message = decode_hex::<16>(message_id)?;
        let connection = self.connect()?;
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM message WHERE id = ?1)",
                params![message],
                |row| row.get(0),
            )
            .map_err(|_| MessageError::Database)?;
        if !exists {
            return Err(MessageError::UnknownMessage);
        }
        Ok(MessageRelationships {
            references: relationship_ids(&connection, message_id, true)?,
            referenced_by: relationship_ids(&connection, message_id, false)?,
        })
    }

    pub fn search(&self, search: MessageSearch) -> Result<Vec<MessageSearchHit>, MessageError> {
        let edition = decode_hex::<32>(&search.edition_id)?;
        let text = validate_search_text(&search.text)?;
        if search
            .section
            .as_ref()
            .is_some_and(|section| section.is_empty() || section.len() > 256)
        {
            return Err(MessageError::InvalidInput);
        }
        let connection = self.connect()?;
        let section = search.section.as_deref();
        let (sql, term) = if text.chars().count() < 3 {
            (
                "SELECT message_id, conversation_id, section_id, selected_text, plain_text
                 FROM message_search
                 WHERE edition_id = ?2 AND (?3 IS NULL OR section_id = ?3)
                   AND (selected_text LIKE ?1 ESCAPE '\\' OR plain_text LIKE ?1 ESCAPE '\\')
                 ORDER BY message_id LIMIT 200",
                format!("%{}%", escape_like(text)),
            )
        } else {
            (
                "SELECT message_id, conversation_id, section_id, selected_text, plain_text
                 FROM message_search
                 WHERE message_search MATCH ?1 AND edition_id = ?2
                   AND (?3 IS NULL OR section_id = ?3)
                 ORDER BY rank, message_id LIMIT 200",
                format!("\"{}\"", text.replace('"', "\"\"")),
            )
        };
        let mut statement = connection
            .prepare(sql)
            .map_err(|_| MessageError::Database)?;
        statement
            .query_map(params![term, encode_hex(&edition), section], |row| {
                Ok(MessageSearchHit {
                    message_id: row.get(0)?,
                    conversation_id: row.get(1)?,
                    section: row.get(2)?,
                    selected_text: row.get(3)?,
                    text: row.get(4)?,
                    target: None,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    /// Book notes navigate to matching bodies and root quotations, not to inherited FTS rows.
    pub fn search_note_targets(
        &self,
        search: MessageSearch,
    ) -> Result<Vec<MessageSearchHit>, MessageError> {
        self.search_note_targets_page(search, 0)
    }

    pub fn search_note_targets_page(
        &self,
        search: MessageSearch,
        offset: u32,
    ) -> Result<Vec<MessageSearchHit>, MessageError> {
        let edition = decode_hex::<32>(&search.edition_id)?;
        let text = validate_search_text(&search.text)?;
        let section = search.section.as_deref();
        if section.is_some_and(|value| value.is_empty() || value.len() > 256) {
            return Err(MessageError::InvalidInput);
        }
        let (body_match, source_match, term) = if text.chars().count() < 3 {
            (
                "plain_text LIKE ?1 ESCAPE '\\'",
                "selected_text LIKE ?1 ESCAPE '\\'",
                format!("%{}%", escape_like(text)),
            )
        } else {
            (
                "plain_text MATCH ?1",
                "selected_text MATCH ?1",
                format!("\"{}\"", text.replace('"', "\"\"")),
            )
        };
        let connection = self.connect()?;
        let sql = format!(
            "WITH hits AS (
                SELECT unhex(message_id) AS id, 0 AS is_source
                FROM message_search
                WHERE edition_id = ?2 AND (?3 IS NULL OR section_id = ?3) AND {body_match}
                UNION ALL
                SELECT unhex(message_id), 1
                FROM message_search
                WHERE edition_id = ?2 AND (?3 IS NULL OR section_id = ?3) AND {source_match}
             )
             SELECT lower(hex(m.id)), lower(hex(c.id)), anchor.section_id,
                    anchor.selected_text, revision.plain_text, hits.is_source,
                    lower(hex(root.id)),
                    lower(hex(CASE hits.is_source WHEN 1 THEN anchor.id ELSE revision.id END)),
                    m.updated_at_ms
             FROM hits
             JOIN message m ON m.id = hits.id
             JOIN message_revision revision
               ON revision.id = m.current_revision_id AND revision.message_id = m.id
             JOIN conversation c ON c.id = m.conversation_id AND c.edition_id = ?4
             JOIN message root ON root.id = c.root_message_id AND root.conversation_id = c.id
             JOIN source_anchor anchor
               ON anchor.id = root.current_source_anchor_id AND anchor.message_id = root.id
             WHERE m.deleted_at_ms IS NULL AND root.deleted_at_ms IS NULL
               AND (?3 IS NULL OR anchor.section_id = ?3)
               AND (CASE hits.is_source WHEN 1 THEN m.id = root.id ELSE revision.kind = 'text' END)
             ORDER BY m.updated_at_ms DESC, m.id, hits.is_source
             LIMIT 200 OFFSET ?5"
        );
        let mut statement = connection
            .prepare(&sql)
            .map_err(|_| MessageError::Database)?;
        statement
            .query_map(
                params![term, encode_hex(&edition), section, edition, offset],
                |row| {
                    Ok(MessageSearchHit {
                        message_id: row.get(0)?,
                        conversation_id: row.get(1)?,
                        section: row.get(2)?,
                        selected_text: row.get(3)?,
                        text: row.get(4)?,
                        target: Some(MessageSearchTarget {
                            kind: if row.get::<_, bool>(5)? {
                                MessageSearchTargetKind::Source
                            } else {
                                MessageSearchTargetKind::Message
                            },
                            root_message_id: row.get(6)?,
                            version_id: row.get(7)?,
                            updated_at: row.get(8)?,
                        }),
                    })
                },
            )
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    pub fn reading_memory_search(
        &self,
        query: &str,
    ) -> Result<Vec<ReadingMemoryHit>, MessageError> {
        self.reading_memory_search_with(
            query,
            ReadingMemoryFilter::All,
            ReadingMemorySort::Relevance,
        )
    }

    pub fn reading_memory_search_with(
        &self,
        query: &str,
        filter: ReadingMemoryFilter,
        sort: ReadingMemorySort,
    ) -> Result<Vec<ReadingMemoryHit>, MessageError> {
        self.reading_memory_search_scoped(query, filter, sort, None)
    }

    pub fn reading_memory_search_scoped(
        &self,
        query: &str,
        filter: ReadingMemoryFilter,
        sort: ReadingMemorySort,
        edition_id: Option<&str>,
    ) -> Result<Vec<ReadingMemoryHit>, MessageError> {
        self.reading_memory_search_scoped_page(query, filter, sort, edition_id, 0)
    }

    pub fn reading_memory_search_scoped_page(
        &self,
        query: &str,
        filter: ReadingMemoryFilter,
        sort: ReadingMemorySort,
        edition_id: Option<&str>,
        offset: u32,
    ) -> Result<Vec<ReadingMemoryHit>, MessageError> {
        self.reading_review_page(query, filter, sort, edition_id, offset, None)
    }

    pub fn reading_review_page(
        &self,
        query: &str,
        filter: ReadingMemoryFilter,
        sort: ReadingMemorySort,
        edition_id: Option<&str>,
        offset: u32,
        review: Option<ReadingReview>,
    ) -> Result<Vec<ReadingMemoryHit>, MessageError> {
        let mut edition = edition_id.map(decode_hex::<32>).transpose()?;
        let mut start = 0;
        let mut end = 0;
        let mut excluded = None;
        let mut target = None;
        let mut time = "m.updated_at_ms";
        let mut order = "DESC";
        let mut group = "";
        let mut revision_join = "";
        let mut projection = "";
        let ordinary = review.is_none();
        let criterion = match review {
            None => "",
            Some(ReadingReview::Revisited) => {
                revision_join = "JOIN message_revision latest ON latest.id = m.current_revision_id";
                time = "latest.created_at_ms";
                projection = ", row_number() OVER (PARTITION BY m.conversation_id ORDER BY latest.created_at_ms DESC, m.ordinal DESC) AS recency";
                group = "WHERE recency = 1";
                "AND (m.ordinal > 0 OR EXISTS (SELECT 1 FROM message_revision r WHERE r.message_id = m.id AND r.id <> m.current_revision_id))"
            }
            Some(ReadingReview::Unanswered) => {
                "AND EXISTS (SELECT 1 FROM message_revision r WHERE r.id = m.current_revision_id
                    AND (instr(r.plain_text, '?') OR instr(r.plain_text, '？')))
                 AND m.id NOT IN (SELECT reply_to_message_id FROM message
                    WHERE reply_to_message_id IS NOT NULL AND deleted_at_ms IS NULL)"
            }
            Some(ReadingReview::Anniversary {
                start: from,
                end: to,
            }) => {
                if from < 0 || to <= from || to - from > 26 * 3600 * 1000 {
                    return Err(MessageError::InvalidInput);
                }
                start = from;
                end = to;
                time = "m.created_at_ms";
                "AND m.created_at_ms >= ?4 AND m.created_at_ms < ?5"
            }
            Some(ReadingReview::Timeline) => {
                time = "m.created_at_ms";
                order = "ASC";
                ""
            }
            Some(ReadingReview::Related { exclude }) => {
                excluded = Some(decode_hex::<32>(&exclude)?);
                "AND m.ordinal = 0 AND NOT EXISTS (SELECT 1 FROM conversation c WHERE c.id = m.conversation_id AND c.edition_id = ?6)"
            }
            Some(ReadingReview::Message { edition: book, id }) => {
                edition = Some(decode_hex::<32>(&book)?);
                target = Some(decode_hex::<16>(&id)?);
                "AND m.id = ?7"
            }
        };
        let source_projection = filter == ReadingMemoryFilter::Source;
        let (source, predicate, term, relevance_available) = if query.trim().is_empty() {
            ("message m", "", None, false)
        } else {
            let text = validate_search_text(query)?;
            let source = "message_search
                          JOIN message m ON m.id = unhex(message_search.message_id)";
            if text.chars().count() < 3 {
                (
                    source,
                    if source_projection {
                        "AND message_search.selected_text LIKE ?1 ESCAPE '\\'"
                    } else {
                        "AND (message_search.selected_text LIKE ?1 ESCAPE '\\'
                           OR message_search.plain_text LIKE ?1 ESCAPE '\\')"
                    },
                    Some(format!("%{}%", escape_like(text))),
                    false,
                )
            } else {
                (
                    source,
                    if source_projection {
                        "AND message_search.selected_text MATCH ?1"
                    } else {
                        "AND message_search MATCH ?1"
                    },
                    Some(format!("\"{}\"", text.replace('"', "\"\""))),
                    true,
                )
            }
        };
        let kind = match filter {
            ReadingMemoryFilter::All => "",
            ReadingMemoryFilter::Source => "AND m.ordinal = 0",
            ReadingMemoryFilter::Annotation => "AND m.ordinal = 0 AND EXISTS (
                SELECT 1 FROM message_revision r WHERE r.id = m.current_revision_id AND r.kind = 'source-only')",
            ReadingMemoryFilter::Conversation => "AND EXISTS (
                SELECT 1 FROM message_revision r WHERE r.id = m.current_revision_id AND r.kind = 'text')",
        };
        let body = if source_projection {
            "''"
        } else {
            "revision.plain_text"
        };
        let score = if ordinary && relevance_available && sort == ReadingMemorySort::Relevance {
            "message_search.rank"
        } else {
            "0"
        };
        let sql = format!(
            "WITH candidates AS (
                 SELECT m.id, {time} AS event_time, {score} AS score {projection}
                 FROM {source} {revision_join}
                 WHERE m.deleted_at_ms IS NULL {predicate} {kind} {criterion}
                   AND (?2 IS NULL OR EXISTS (
                       SELECT 1 FROM conversation c WHERE c.id = m.conversation_id AND c.edition_id = ?2))
                   AND ((m.ordinal = 0 AND m.current_source_anchor_id IS NOT NULL) OR
                        (m.ordinal > 0 AND EXISTS (
                           SELECT 1 FROM conversation c JOIN message root ON root.id = c.root_message_id
                           WHERE c.id = m.conversation_id AND root.deleted_at_ms IS NULL
                             AND root.current_source_anchor_id IS NOT NULL)))
             ), page AS MATERIALIZED (
                 SELECT id, event_time, score FROM candidates {group}
                 ORDER BY score, event_time {order}, id
                 LIMIT 200 OFFSET ?3
             )
             SELECT lower(hex(m.id)), lower(hex(root.id)), lower(hex(c.id)),
                    lower(hex(e.id)), e.title, e.authors_json, anchor.section_id,
                    anchor.selected_text, {body},
                    anchor.current_locator_json, m.updated_at_ms, m.created_at_ms, revision.created_at_ms
             FROM page JOIN message m ON m.id = page.id
             JOIN message_revision revision ON revision.id = m.current_revision_id
             JOIN conversation c ON c.id = m.conversation_id
             JOIN edition e ON e.id = c.edition_id
             JOIN message root ON root.id = c.root_message_id
             JOIN source_anchor anchor ON anchor.id = root.current_source_anchor_id
             ORDER BY page.score, page.event_time {order}, page.id"
        );
        let connection = self.connect()?;
        let mut statement = connection
            .prepare(&sql)
            .map_err(|_| MessageError::Database)?;
        let values: [&dyn rusqlite::ToSql; 7] =
            [&term, &edition, &offset, &start, &end, &excluded, &target];
        let arguments = values.into_iter().take(statement.parameter_count());
        let rows = statement
            .query_map(rusqlite::params_from_iter(arguments), |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, String>(9)?,
                    row.get::<_, i64>(10)?,
                    row.get::<_, i64>(11)?,
                    row.get::<_, i64>(12)?,
                ))
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)?;
        rows.into_iter()
            .map(
                |(
                    message_id,
                    root_message_id,
                    conversation_id,
                    edition_id,
                    title,
                    authors_json,
                    section,
                    selected_text,
                    text,
                    canonical_locator,
                    updated_at,
                    created_at,
                    revised_at,
                )| {
                    let authors = serde_json::from_str::<Vec<String>>(&authors_json)
                        .map_err(|_| MessageError::CorruptData)?;
                    Ok(ReadingMemoryHit {
                        created_at,
                        revised_at,
                        message_id,
                        root_message_id,
                        conversation_id,
                        edition_id,
                        title,
                        authors,
                        section,
                        selected_text,
                        text,
                        canonical_locator,
                        updated_at,
                    })
                },
            )
            .collect()
    }

    pub fn revisions(&self, message_id: &str) -> Result<Vec<RevisionView>, MessageError> {
        let message = decode_hex::<16>(message_id)?;
        let connection = self.connect()?;
        if !connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM message WHERE id = ?1)",
                params![message],
                |row| row.get::<_, bool>(0),
            )
            .map_err(|_| MessageError::Database)?
        {
            return Err(MessageError::UnknownMessage);
        }
        let mut statement = connection
            .prepare(
                "SELECT id, kind, plain_text, content_json, created_at_ms FROM message_revision WHERE message_id = ?1 ORDER BY created_at_ms, id",
            )
            .map_err(|_| MessageError::Database)?;
        statement
            .query_map(params![message], |row| {
                let id: Vec<u8> = row.get(0)?;
                Ok(RevisionView {
                    id: encode_hex(&id),
                    kind: row.get(1)?,
                    text: row.get(2)?,
                    content_json: row.get(3)?,
                    created_at: row.get(4)?,
                })
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)
    }

    pub fn source_captures(
        &self,
        message_id: &str,
    ) -> Result<Vec<SourceCaptureView>, MessageError> {
        let message = decode_hex::<16>(message_id)?;
        let connection = self.connect()?;
        let current: Option<Vec<u8>> = connection
            .query_row(
                "SELECT current_source_anchor_id FROM message WHERE id = ?1",
                params![message],
                |row| row.get(0),
            )
            .map_err(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => MessageError::UnknownMessage,
                _ => MessageError::Database,
            })?;
        let mut statement = connection
            .prepare(
                "SELECT a.id, a.original_locator_json, a.current_locator_json, a.section_id,
                        a.selected_text, a.prefix_text, a.suffix_text, a.content_hash, a.created_at_ms,
                        s.id, s.fragment_html, s.reader_css, s.book_css, s.user_css, s.presentation_json
                 FROM source_anchor a
                 JOIN source_snapshot s ON s.id = a.snapshot_id
                 WHERE a.message_id = ?1
                 ORDER BY a.created_at_ms, a.id",
            )
            .map_err(|_| MessageError::Database)?;
        let rows = statement
            .query_map(params![message], |row| {
                Ok((
                    row.get::<_, Vec<u8>>(0)?,
                    MessageSourceView {
                        id: String::new(),
                        original_locator: row.get(1)?,
                        canonical_locator: row.get(2)?,
                        section: row.get(3)?,
                        selected_text: row.get(4)?,
                        prefix_text: row.get(5)?,
                        suffix_text: row.get(6)?,
                        content_hash: encode_hex(&row.get::<_, Vec<u8>>(7)?),
                    },
                    row.get::<_, i64>(8)?,
                    row.get::<_, Vec<u8>>(9)?,
                    SourceSnapshotView {
                        fragment_html: row.get(10)?,
                        reader_css: row.get(11)?,
                        book_css: row.get(12)?,
                        user_css: row.get(13)?,
                        presentation_json: row.get(14)?,
                        resources: Vec::new(),
                    },
                ))
            })
            .map_err(|_| MessageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| MessageError::Database)?;
        drop(statement);
        rows.into_iter()
            .map(
                |(source_id, mut source, created_at, snapshot_id, mut snapshot)| {
                    source.id = encode_hex(&source_id);
                    snapshot.resources = snapshot_resources(&connection, &snapshot_id)?;
                    Ok(SourceCaptureView {
                        current: current.as_deref() == Some(source_id.as_slice()),
                        source,
                        snapshot,
                        created_at,
                    })
                },
            )
            .collect()
    }

    pub fn read_snapshot_resource(
        &self,
        source_id: &str,
        source_path: &str,
    ) -> Result<SnapshotResourceData, MessageError> {
        validate_resource_path(source_path)?;
        let source = decode_hex::<16>(source_id)?;
        let connection = self.connect()?;
        let (media_type, expected_hash, asset_name, byte_length): (String, Vec<u8>, String, i64) =
            connection
                .query_row(
                    "SELECT r.media_type, r.content_hash, r.asset_name, r.byte_length
                 FROM source_anchor a
                 JOIN snapshot_resource r ON r.snapshot_id = a.snapshot_id
                 WHERE a.id = ?1 AND r.source_path = ?2",
                    params![source, source_path],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                )
                .map_err(|error| match error {
                    rusqlite::Error::QueryReturnedNoRows => MessageError::InvalidInput,
                    _ => MessageError::Database,
                })?;
        let byte_length = u64::try_from(byte_length).map_err(|_| MessageError::CorruptData)?;
        let bytes = self.read_asset(&asset_name, &expected_hash, byte_length)?;
        Ok(SnapshotResourceData {
            media_type,
            content_hash: encode_hex(&expected_hash),
            bytes,
        })
    }
}

fn escape_like(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn validate_search_text(value: &str) -> Result<&str, MessageError> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 256 {
        Err(MessageError::InvalidInput)
    } else {
        Ok(value)
    }
}

fn snapshot_resources(
    connection: &Connection,
    snapshot: &[u8],
) -> Result<Vec<SnapshotResourceView>, MessageError> {
    let mut statement = connection
        .prepare(
            "SELECT source_path, media_type, content_hash, byte_length
             FROM snapshot_resource WHERE snapshot_id = ?1 ORDER BY source_path",
        )
        .map_err(|_| MessageError::Database)?;
    statement
        .query_map(params![snapshot], |row| {
            let hash: Vec<u8> = row.get(2)?;
            let byte_length: i64 = row.get(3)?;
            Ok(SnapshotResourceView {
                path: row.get(0)?,
                media_type: row.get(1)?,
                content_hash: encode_hex(&hash),
                byte_length: byte_length as u64,
            })
        })
        .map_err(|_| MessageError::Database)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| MessageError::Database)
}

fn relationship_ids(
    connection: &Connection,
    message_id: &str,
    outgoing: bool,
) -> Result<Vec<String>, MessageError> {
    let message = decode_hex::<16>(message_id)?;
    let sql = if outgoing {
        "SELECT target_message_id FROM message_reference WHERE source_message_id = ?1
         UNION
         SELECT reply_to_message_id FROM message WHERE id = ?1 AND reply_to_message_id IS NOT NULL
         ORDER BY target_message_id"
    } else {
        "SELECT source_message_id FROM message_reference WHERE target_message_id = ?1
         UNION
         SELECT id FROM message WHERE reply_to_message_id = ?1
         ORDER BY source_message_id"
    };
    let mut statement = connection
        .prepare(sql)
        .map_err(|_| MessageError::Database)?;
    statement
        .query_map(params![message], |row| {
            let id: Vec<u8> = row.get(0)?;
            Ok(encode_hex(&id))
        })
        .map_err(|_| MessageError::Database)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| MessageError::Database)
}

fn reference_previews(
    connection: &Connection,
    conversation: &[u8],
) -> Result<std::collections::HashMap<String, Vec<MessageReferencePreview>>, MessageError> {
    let mut statement = connection.prepare(
        "SELECT lower(hex(origin.id)), lower(hex(target.id)), revision.plain_text, anchor.selected_text,
                target.deleted_at_ms IS NOT NULL OR root.deleted_at_ms IS NOT NULL
         FROM message origin
         JOIN message_reference relation ON relation.source_message_id = origin.id
         JOIN message target ON target.id = relation.target_message_id
         JOIN conversation c ON c.id = target.conversation_id
         JOIN message root ON root.id = c.root_message_id
         JOIN message_revision revision ON revision.id = target.current_revision_id
         LEFT JOIN source_anchor anchor ON anchor.id = target.current_source_anchor_id
         WHERE origin.conversation_id = ?1 ORDER BY target.id"
    ).map_err(|_| MessageError::Database)?;
    let mut groups = std::collections::HashMap::<String, Vec<MessageReferencePreview>>::new();
    let rows = statement
        .query_map(params![conversation], |row| {
            let deleted: bool = row.get(4)?;
            let note: String = row.get(2)?;
            let source: Option<String> = row.get(3)?;
            Ok((
                row.get::<_, String>(0)?,
                MessageReferencePreview {
                    id: row.get(1)?,
                    text: if deleted {
                        String::new()
                    } else if note.is_empty() {
                        source.unwrap_or_default()
                    } else {
                        note
                    },
                    deleted,
                },
            ))
        })
        .map_err(|_| MessageError::Database)?;
    for row in rows {
        let (key, preview) = row.map_err(|_| MessageError::Database)?;
        groups.entry(key).or_default().push(preview);
    }
    Ok(groups)
}
