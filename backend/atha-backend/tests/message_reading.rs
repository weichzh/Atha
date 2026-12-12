use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    time::SystemTime,
};

use atha_backend::messages::{
    EditionInput, LegacyAnnotationInput, LegacyImport, MessageSearch, MessageSearchTargetKind,
    MessageStore, ReadingMemoryFilter, ReadingMemorySort, ReplyDraft, ReselectDraft, RichTextInput,
    RootMessageDraft, SnapshotResourceInput, SourceAnchorInput, SourceSnapshotInput,
};
use sha2::{Digest, Sha256};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

struct TestRoot(PathBuf);

impl TestRoot {
    fn new(name: &str) -> Self {
        let nonce = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("test clock")
            .as_nanos();
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target/test-data")
            .join(format!("{name}-{}-{nonce}", std::process::id()));
        fs::create_dir_all(&path).expect("create test root");
        Self(path)
    }
}

impl Drop for TestRoot {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn edition() -> EditionInput {
    EditionInput {
        content_version: "11".repeat(32),
        title: "数学及其历史".into(),
        authors: vec!["测试作者".into()],
    }
}

fn text_hash(value: &str) -> String {
    Sha256::digest(value.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(windows)]
fn link_directory(target: &Path, link: &Path) {
    let target = fs::canonicalize(target).expect("canonicalize junction target");
    let link = fs::canonicalize(link.parent().expect("junction parent"))
        .expect("canonicalize junction parent")
        .join(link.file_name().expect("junction name"));
    let status = std::process::Command::new("cmd.exe")
        .args(["/d", "/c", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .status()
        .expect("run mklink");
    assert!(status.success(), "create directory junction");
}

#[cfg(unix)]
fn link_directory(target: &Path, link: &Path) {
    std::os::unix::fs::symlink(target, link).expect("create directory symlink");
}

#[cfg(windows)]
fn remove_directory_link(link: &Path) {
    fs::remove_dir(link).expect("remove directory junction");
}

#[cfg(unix)]
fn remove_directory_link(link: &Path) {
    fs::remove_file(link).expect("remove directory symlink");
}

#[cfg(windows)]
fn link_file(target: &Path, link: &Path) {
    std::os::windows::fs::symlink_file(target, link).expect("create file symlink");
}

#[cfg(unix)]
fn link_file(target: &Path, link: &Path) {
    std::os::unix::fs::symlink(target, link).expect("create file symlink");
}

fn anchor() -> SourceAnchorInput {
    let selected_text = "算术与几何";
    SourceAnchorInput {
        canonical_locator: r#"{"schema":1,"contentVersion":"1111111111111111111111111111111111111111111111111111111111111111","start":{"section":"section-1","offset":10},"end":{"section":"section-1","offset":15}}"#.into(),
        section: "section-1".into(),
        selected_text: selected_text.into(),
        prefix_text: "第一章".into(),
        suffix_text: "之间".into(),
        content_hash: text_hash(selected_text),
    }
}

fn snapshot() -> SourceSnapshotInput {
    SourceSnapshotInput {
        fragment_html: "<p>算术与几何</p>".into(),
        reader_css: ".book { color: #222; }".into(),
        book_css: "p { text-indent: 2em; }".into(),
        user_css: String::new(),
        presentation_json: r#"{"schema":1,"theme":"paper","brightness":100,"fontSize":19,"fontFamily":"book","density":"standard"}"#.into(),
        resources: Vec::new(),
    }
}

fn snapshot_for(selected_text: &str) -> SourceSnapshotInput {
    let mut value = snapshot();
    value.fragment_html = format!("<p>{selected_text}</p>");
    value
}

fn set_anchor_text(anchor: &mut SourceAnchorInput, selected_text: &str) {
    set_anchor_for_edition(anchor, &edition(), selected_text);
}

fn set_anchor_for_edition(
    anchor: &mut SourceAnchorInput,
    edition: &EditionInput,
    selected_text: &str,
) {
    set_anchor_at(anchor, edition, selected_text, 10);
}

fn set_anchor_at(
    anchor: &mut SourceAnchorInput,
    edition: &EditionInput,
    selected_text: &str,
    start: usize,
) {
    let end = start + selected_text.encode_utf16().count();
    anchor.selected_text = selected_text.into();
    anchor.content_hash = text_hash(selected_text);
    anchor.canonical_locator = serde_json::json!({
        "schema": 1,
        "contentVersion": edition.content_version,
        "start": { "section": anchor.section, "offset": start },
        "end": { "section": anchor.section, "offset": end }
    })
    .to_string();
}

fn tamper_export_manifest(
    source: &Path,
    target: &Path,
    mutate: impl FnOnce(&mut serde_json::Value),
) {
    let mut mutate = Some(mutate);
    rewrite_archive(source, target, |name, bytes| {
        if name != "manifest.json" {
            return;
        }
        let mut value = serde_json::from_slice(bytes).expect("parse manifest");
        mutate.take().expect("mutate manifest")(&mut value);
        *bytes = serde_json::to_vec_pretty(&value).expect("serialize manifest");
    });
}

fn rewrite_archive(source: &Path, target: &Path, mut mutate: impl FnMut(&str, &mut Vec<u8>)) {
    let mut archive = ZipArchive::new(File::open(source).expect("open source export"))
        .expect("read source export");
    let mut entries = Vec::with_capacity(archive.len());
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).expect("read export entry");
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).expect("read export bytes");
        mutate(entry.name(), &mut bytes);
        entries.push((entry.name().to_owned(), bytes));
    }

    let mut writer = ZipWriter::new(File::create(target).expect("create tampered export"));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for (name, bytes) in entries {
        writer
            .start_file(name, options)
            .expect("start export entry");
        writer.write_all(&bytes).expect("write export entry");
    }
    writer.finish().expect("finish tampered export");
}

fn replace_backup_database(source: &Path, target: &Path, database: &[u8]) {
    let hash = Sha256::digest(database)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    rewrite_archive(source, target, |name, bytes| match name {
        "Messages.sqlite3" => *bytes = database.to_vec(),
        "manifest.json" => {
            let mut manifest =
                serde_json::from_slice::<serde_json::Value>(bytes).expect("parse backup manifest");
            manifest["database"]["contentHash"] = hash.clone().into();
            manifest["database"]["byteLength"] = (database.len() as u64).into();
            *bytes = serde_json::to_vec_pretty(&manifest).expect("serialize backup manifest");
        }
        _ => {}
    });
}

fn forge_backup_database(
    source: &Path,
    target: &Path,
    staged_database: &Path,
    valid_database: &[u8],
    sql: &str,
) {
    fs::write(staged_database, valid_database).expect("stage valid backup database");
    let connection = rusqlite::Connection::open(staged_database).expect("open staged database");
    connection
        .execute_batch("PRAGMA journal_mode=DELETE;")
        .expect("disable staged WAL");
    connection
        .execute_batch(sql)
        .expect("forge backup database");
    drop(connection);
    let database = fs::read(staged_database).expect("read forged database");
    replace_backup_database(source, target, &database);
}

#[test]
fn backup_uses_shared_maintenance_lock() {
    let root = TestRoot::new("message-backup-maintenance-lock");
    let store = MessageStore::open(&root.0).expect("open store");
    let maintenance_path = root.0.join("Messages/Assets/.atha-maintenance.lock");
    let maintenance = OpenOptions::new()
        .read(true)
        .write(true)
        .open(maintenance_path)
        .expect("open maintenance lock");

    fs2::FileExt::try_lock_shared(&maintenance).expect("hold shared maintenance lock");
    store
        .create_backup(root.0.join("shared.atha-backup"))
        .expect("create backup while another reader holds the lock");
    fs2::FileExt::unlock(&maintenance).expect("release shared maintenance lock");

    fs2::FileExt::try_lock_exclusive(&maintenance).expect("hold exclusive maintenance lock");
    assert_eq!(
        store.create_backup(root.0.join("exclusive.atha-backup")),
        Err(atha_backend::messages::MessageError::Backup)
    );
    assert!(!root.0.join("exclusive.atha-backup").exists());
}

#[test]
fn full_backup_restores_wal_database_and_referenced_assets() {
    let root = TestRoot::new("message-full-backup");
    let store = MessageStore::open(&root.0).expect("open store");
    let database = root.0.join("Messages/Messages.sqlite3");
    let keeper = rusqlite::Connection::open(&database).expect("open WAL keeper");
    keeper
        .execute_batch("BEGIN; SELECT count(*) FROM message;")
        .expect("hold WAL reader");

    let mut captured = snapshot();
    captured.fragment_html = "<p>算术与几何<img src=\"images/backup.png\"></p>".into();
    captured.resources.push(SnapshotResourceInput {
        path: "images/backup.png".into(),
        media_type: "image/png".into(),
        bytes: b"backup snapshot asset".to_vec(),
    });
    let first = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: captured,
            text: Some("备份内笔记".into()),
        })
        .expect("create backed up message");
    assert!(database.with_file_name("Messages.sqlite3-wal").is_file());

    let archive = root.0.join("messages.atha-backup");
    store.create_backup(&archive).expect("create full backup");
    let original_archive = fs::read(&archive).expect("read full backup");
    assert_eq!(
        store.create_backup(&archive),
        Err(atha_backend::messages::MessageError::Backup)
    );
    assert_eq!(
        fs::read(&archive).expect("reread full backup"),
        original_archive
    );
    keeper
        .execute_batch("ROLLBACK")
        .expect("release WAL reader");

    let mut second_anchor = anchor();
    set_anchor_text(&mut second_anchor, "备份后原文");
    let mut second_snapshot = snapshot_for("备份后原文");
    second_snapshot.fragment_html = "<p>备份后原文<img src=\"images/later.png\"></p>".into();
    second_snapshot.resources.push(SnapshotResourceInput {
        path: "images/later.png".into(),
        media_type: "image/png".into(),
        bytes: b"asset created after backup".to_vec(),
    });
    store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: second_anchor,
            snapshot: second_snapshot,
            text: Some("不应在恢复后保留".into()),
        })
        .expect("create post-backup message");
    let later_asset = root
        .0
        .join("Messages/Assets")
        .join(text_hash("asset created after backup"));
    let backed_up_asset = root
        .0
        .join("Messages/Assets")
        .join(text_hash("backup snapshot asset"));
    fs::write(&backed_up_asset, b"corrupt before restore").expect("corrupt backed up asset");
    assert_eq!(
        store
            .roots(&edition().content_version, None)
            .expect("list before restore")
            .len(),
        2
    );

    store.restore_backup(&archive).expect("restore full backup");
    let restored = store
        .roots(&edition().content_version, None)
        .expect("list restored roots");
    assert_eq!(restored.len(), 1);
    assert_eq!(restored[0].message_id, first.message_id);
    let captures = store
        .source_captures(&first.message_id)
        .expect("load restored capture");
    assert_eq!(
        store
            .read_snapshot_resource(&captures[0].source.id, "images/backup.png")
            .expect("read restored asset")
            .bytes,
        b"backup snapshot asset"
    );
    assert!(store.health().expect("restored health").integrity);
    drop(store);

    let reopened = MessageStore::open(&root.0).expect("reopen restored store");
    assert_eq!(
        reopened
            .roots(&edition().content_version, None)
            .expect("list reopened roots")
            .len(),
        1
    );
    assert!(!later_asset.exists());
    assert!(reopened.health().expect("reopened health").integrity);
}

#[test]
fn invalid_or_busy_restore_keeps_current_message_facts() {
    let root = TestRoot::new("message-restore-rollback");
    let store = MessageStore::open(&root.0).expect("open store");
    store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("备份事实".into()),
        })
        .expect("create backup fact");
    let archive = root.0.join("valid.atha-backup");
    store.create_backup(&archive).expect("create backup");

    let mut current_anchor = anchor();
    set_anchor_text(&mut current_anchor, "当前事实");
    store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: current_anchor,
            snapshot: snapshot_for("当前事实"),
            text: Some("必须保留".into()),
        })
        .expect("create current fact");
    let corrupt = root.0.join("corrupt.atha-backup");
    rewrite_archive(&archive, &corrupt, |name, bytes| {
        if name == "Messages.sqlite3" {
            *bytes = b"not a sqlite database".to_vec();
        }
    });
    assert_eq!(
        store.restore_backup(&corrupt),
        Err(atha_backend::messages::MessageError::InvalidBackup)
    );
    assert_eq!(
        store
            .roots(&edition().content_version, None)
            .expect("list after invalid restore")
            .len(),
        2
    );

    let forged_database_path = root.0.join("forged.sqlite3");
    let valid_database = {
        let mut archive_reader = ZipArchive::new(File::open(&archive).expect("open valid backup"))
            .expect("read valid backup");
        let mut entry = archive_reader
            .by_name("Messages.sqlite3")
            .expect("backup database");
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).expect("read backup database");
        bytes
    };
    let forged = root.0.join("forged.atha-backup");
    forge_backup_database(
        &archive,
        &forged,
        &forged_database_path,
        &valid_database,
        "CREATE TABLE injected(value TEXT);",
    );
    assert_eq!(
        store.restore_backup(&forged),
        Err(atha_backend::messages::MessageError::InvalidBackup)
    );
    assert_eq!(
        store
            .roots(&edition().content_version, None)
            .expect("list after forged restore")
            .len(),
        2
    );

    let unsafe_archive = root.0.join("unsafe-content.atha-backup");
    forge_backup_database(
        &archive,
        &unsafe_archive,
        &forged_database_path,
        &valid_database,
        "UPDATE source_snapshot SET fragment_html = '<script>active</script>';",
    );
    assert_eq!(
        store.restore_backup(&unsafe_archive),
        Err(atha_backend::messages::MessageError::InvalidBackup)
    );
    assert_eq!(
        store
            .roots(&edition().content_version, None)
            .expect("list after unsafe restore")
            .len(),
        2
    );

    let null_search = root.0.join("null-search.atha-backup");
    forge_backup_database(
        &archive,
        &null_search,
        &forged_database_path,
        &valid_database,
        "UPDATE message_search SET conversation_id = NULL WHERE rowid = (SELECT min(rowid) FROM message_search);",
    );
    assert_eq!(
        store.restore_backup(&null_search),
        Err(atha_backend::messages::MessageError::InvalidBackup)
    );

    let invalid_outbox = root.0.join("invalid-outbox.atha-backup");
    forge_backup_database(
        &archive,
        &invalid_outbox,
        &forged_database_path,
        &valid_database,
        "UPDATE outbox_event SET event_type = 'unknown-message-event'
         WHERE rowid = (SELECT min(rowid) FROM outbox_event);",
    );
    assert_eq!(
        store.restore_backup(&invalid_outbox),
        Err(atha_backend::messages::MessageError::InvalidBackup)
    );

    let invalid_legacy = root.0.join("invalid-legacy.atha-backup");
    forge_backup_database(
        &archive,
        &invalid_legacy,
        &forged_database_path,
        &valid_database,
        "INSERT INTO legacy_import_state
             (edition_id, source_key, record_hash, item_count, completed_at_ms)
         SELECT id, 'forged-source', zeroblob(32), 1, 0 FROM edition LIMIT 1;",
    );
    assert_eq!(
        store.restore_backup(&invalid_legacy),
        Err(atha_backend::messages::MessageError::InvalidBackup)
    );
    assert_eq!(
        store
            .roots(&edition().content_version, None)
            .expect("list after semantic restore rejection")
            .len(),
        2
    );

    let database = root.0.join("Messages/Messages.sqlite3");
    let blocker = rusqlite::Connection::open(database).expect("open restore blocker");
    blocker
        .execute_batch("BEGIN IMMEDIATE")
        .expect("hold restore writer");
    assert_eq!(
        store.restore_backup(&archive),
        Err(atha_backend::messages::MessageError::Restore)
    );
    blocker.execute_batch("ROLLBACK").expect("release blocker");
    assert_eq!(
        store
            .roots(&edition().content_version, None)
            .expect("list after busy restore")
            .len(),
        2
    );
    assert!(store.health().expect("rollback health").integrity);
}

#[test]
fn source_only_highlight_is_a_retrievable_root_message() {
    let root = TestRoot::new("message-root");
    let store = MessageStore::open(&root.0).expect("open store");

    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: None,
        })
        .expect("create root message");
    let conversation = store
        .conversation(&created.conversation_id)
        .expect("load conversation");

    assert_eq!(conversation.messages.len(), 1);
    assert_eq!(conversation.messages[0].id, created.message_id);
    assert_eq!(conversation.messages[0].kind, "source-only");
    assert_eq!(conversation.messages[0].text, "");
    assert_eq!(
        conversation.messages[0]
            .source
            .as_ref()
            .expect("root source")
            .selected_text,
        "算术与几何"
    );
}

#[test]
fn adding_a_note_revises_the_same_message_and_rejects_stale_edits() {
    let root = TestRoot::new("message-revision");
    let store = MessageStore::open(&root.0).expect("open store");
    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: None,
        })
        .expect("create highlight");

    let revised = store
        .revise(
            &created.message_id,
            &created.revision_id,
            Some("这是我的笔记"),
        )
        .expect("add note");
    let conversation = store
        .conversation(&created.conversation_id)
        .expect("load conversation");
    let revisions = store
        .revisions(&created.message_id)
        .expect("load revisions");

    assert_eq!(conversation.messages.len(), 1);
    assert_eq!(conversation.messages[0].id, created.message_id);
    assert_eq!(conversation.messages[0].revision_id, revised.revision_id);
    assert_eq!(conversation.messages[0].kind, "text");
    assert_eq!(conversation.messages[0].text, "这是我的笔记");
    assert_eq!(
        revisions
            .iter()
            .map(|revision| (revision.kind.as_str(), revision.text.as_str()))
            .collect::<Vec<_>>(),
        vec![("source-only", ""), ("text", "这是我的笔记")]
    );
    assert_eq!(
        store.revise(&created.message_id, &created.revision_id, Some("过期写入")),
        Err(atha_backend::messages::MessageError::RevisionConflict)
    );
}

#[test]
fn replies_and_message_references_are_queryable_in_both_directions() {
    let root = TestRoot::new("message-relations");
    let store = MessageStore::open(&root.0).expect("open store");
    let first = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("第一条笔记".into()),
        })
        .expect("create first root");
    let mut second_anchor = anchor();
    set_anchor_text(&mut second_anchor, "有理数");
    let second = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: second_anchor,
            snapshot: snapshot_for("有理数"),
            text: Some("第二条笔记".into()),
        })
        .expect("create second root");
    let mut third_anchor = anchor();
    set_anchor_text(&mut third_anchor, "无理数");
    let third = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: third_anchor,
            snapshot: snapshot_for("无理数"),
            text: Some("第三条笔记".into()),
        })
        .expect("create third root");
    let nested = store
        .reply(ReplyDraft {
            conversation_id: second.conversation_id.clone(),
            reply_to_message_id: second.message_id.clone(),
            text: "带引用的笔记".into(),
            rich_text: None,
            reference_ids: vec![third.message_id.clone()],
        })
        .expect("create nested reference");

    let reply = store
        .reply(ReplyDraft {
            conversation_id: first.conversation_id.clone(),
            reply_to_message_id: first.message_id.clone(),
            text: "把两处内容联系起来".into(),
            rich_text: None,
            reference_ids: vec![second.message_id.clone(), nested.message_id.clone()],
        })
        .expect("create reply");
    let conversation = store
        .conversation(&first.conversation_id)
        .expect("load conversation");
    let outgoing = store
        .relationships(&reply.message_id)
        .expect("reply relationships");
    let incoming = store
        .relationships(&second.message_id)
        .expect("referenced relationships");
    let root_incoming = store
        .relationships(&first.message_id)
        .expect("reply parent relationships");
    let roots = store
        .roots(&edition().content_version, None)
        .expect("list roots with latest response");

    assert_eq!(conversation.messages.len(), 2);
    assert_eq!(
        conversation.messages[1].reply_to_message_id,
        Some(first.message_id.clone())
    );
    let mut direct_reference_ids = conversation.messages[1].reference_ids.clone();
    direct_reference_ids.sort();
    let mut expected_reference_ids = vec![second.message_id.clone(), nested.message_id.clone()];
    expected_reference_ids.sort();
    assert_eq!(direct_reference_ids, expected_reference_ids);
    let mut preview_texts = conversation.messages[1]
        .reference_previews
        .iter()
        .map(|preview| preview.text.as_str())
        .collect::<Vec<_>>();
    preview_texts.sort();
    assert_eq!(preview_texts, vec!["带引用的笔记", "第二条笔记"]);
    assert!(
        !conversation.messages[1]
            .reference_ids
            .contains(&third.message_id)
    );
    assert!(conversation.messages[1].created_at > 0);
    assert!(conversation.messages[1].updated_at >= conversation.messages[1].created_at);
    let mut outgoing_ids = outgoing.references;
    outgoing_ids.sort();
    let mut expected_outgoing_ids = expected_reference_ids;
    expected_outgoing_ids.push(first.message_id.clone());
    expected_outgoing_ids.sort();
    assert_eq!(outgoing_ids, expected_outgoing_ids);
    let mut incoming_ids = incoming.referenced_by;
    incoming_ids.sort();
    let mut expected_incoming_ids = vec![nested.message_id, reply.message_id.clone()];
    expected_incoming_ids.sort();
    assert_eq!(incoming_ids, expected_incoming_ids);
    assert_eq!(root_incoming.referenced_by, vec![reply.message_id]);
    assert_eq!(
        roots
            .iter()
            .find(|root| root.message_id == first.message_id)
            .expect("first root")
            .latest_text,
        "把两处内容联系起来"
    );
}

#[test]
fn soft_delete_returns_a_tombstone_without_losing_history_or_relations() {
    let root = TestRoot::new("message-delete");
    let store = MessageStore::open(&root.0).expect("open store");
    let source = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("原始笔记".into()),
        })
        .expect("create source");
    let reply = store
        .reply(ReplyDraft {
            conversation_id: source.conversation_id.clone(),
            reply_to_message_id: source.message_id.clone(),
            text: "保留回复".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create reply");

    store
        .delete(&source.message_id, &source.revision_id)
        .expect("soft delete");
    let conversation = store
        .conversation(&source.conversation_id)
        .expect("load conversation");
    let revisions = store.revisions(&source.message_id).expect("load history");

    assert_eq!(conversation.messages.len(), 2);
    assert!(conversation.messages[0].deleted);
    assert_eq!(conversation.messages[0].text, "");
    assert!(conversation.messages[0].source.is_none());
    assert_eq!(conversation.messages[1].id, reply.message_id);
    assert_eq!(revisions[0].text, "原始笔记");
    let version = edition().content_version;
    let item = store.trash(&version).unwrap().pop().unwrap();
    assert!(item.root);
    assert!(store.restore_deleted(&"44".repeat(32), &item).is_err());
    store.restore_deleted(&version, &item).unwrap();
    assert!(store.restore_deleted(&version, &item).is_err());
    assert_eq!(store.reading_memory_search("原始笔记").unwrap().len(), 1);
    store.delete(&reply.message_id, &reply.revision_id).unwrap();
    let connection = rusqlite::Connection::open(root.0.join("Messages/Messages.sqlite3")).unwrap();
    connection
        .execute(
            "UPDATE message SET created_at_ms = created_at_ms + 60000,
        updated_at_ms = updated_at_ms + 60000, deleted_at_ms = deleted_at_ms + 60000
        WHERE deleted_at_ms IS NOT NULL",
            [],
        )
        .unwrap();
    drop(connection);
    let deleted_reply = store.trash(&version).unwrap().pop().unwrap();
    assert!(!deleted_reply.root);
    store.restore_deleted(&version, &deleted_reply).unwrap();
    assert_eq!(store.reading_memory_search("保留回复").unwrap().len(), 1);
    let backup = root.0.join("restored.atha-backup");
    store.create_backup(&backup).unwrap();
    store.restore_backup(&backup).unwrap();
    assert_eq!(
        store
            .conversation(&source.conversation_id)
            .unwrap()
            .messages[1]
            .text,
        "保留回复"
    );
}

#[test]
fn search_indexes_only_current_undeleted_revisions_and_filters_sections() {
    let root = TestRoot::new("message-search");
    let store = MessageStore::open(&root.0).expect("open store");
    let first = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("这是一条原始笔记".into()),
        })
        .expect("create first");
    let mut second_anchor = anchor();
    second_anchor.section = "section-2".into();
    set_anchor_text(&mut second_anchor, "代数结构");
    let second = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: second_anchor,
            snapshot: snapshot_for("代数结构"),
            text: Some("即将删除的笔记".into()),
        })
        .expect("create second");
    store
        .revise(
            &first.message_id,
            &first.revision_id,
            Some("更新后的几何笔记"),
        )
        .expect("revise first");
    store
        .delete(&second.message_id, &second.revision_id)
        .expect("delete second");

    let current = store
        .search(MessageSearch {
            edition_id: edition().content_version,
            text: "更新后的几何".into(),
            section: Some("section-1".into()),
        })
        .expect("search current");
    let old = store
        .search(MessageSearch {
            edition_id: edition().content_version,
            text: "原始笔记".into(),
            section: None,
        })
        .expect("search old");
    let deleted = store
        .search(MessageSearch {
            edition_id: edition().content_version,
            text: "即将删除".into(),
            section: None,
        })
        .expect("search deleted");

    assert_eq!(current.len(), 1);
    assert_eq!(current[0].message_id, first.message_id);
    assert_eq!(current[0].section, "section-1");
    assert!(old.is_empty());
    assert!(deleted.is_empty());
}

#[test]
fn book_note_search_returns_exact_current_targets_before_the_limit() {
    let fixture = TestRoot::new("book-note-search-targets");
    let store = MessageStore::open(&fixture.0).expect("open store");
    let create = |edition: EditionInput, section: &str, source: &str, text: Option<&str>| {
        let mut anchor = anchor();
        anchor.section = section.into();
        set_anchor_for_edition(&mut anchor, &edition, source);
        store
            .create_root(RootMessageDraft {
                edition,
                anchor,
                snapshot: snapshot_for(source),
                text: text.map(str::to_owned),
            })
            .expect("create search fixture root")
    };
    let reply = |root: &atha_backend::messages::CreatedRoot, text: &str| {
        store
            .reply(ReplyDraft {
                conversation_id: root.conversation_id.clone(),
                reply_to_message_id: root.message_id.clone(),
                text: text.into(),
                rich_text: None,
                reference_ids: Vec::new(),
            })
            .expect("create search fixture reply")
    };
    let root = create(
        edition(),
        "section-1",
        "共同记录 %_",
        Some("共同记录的根笔记"),
    );
    let earlier = reply(&root, "较早的共同记录回复");
    for _ in 0..205 {
        reply(&root, "较晚的讨论不含查询词");
    }
    let other_chapter = create(
        edition(),
        "section-2",
        "独立原文",
        Some("共同记录的别章笔记"),
    );
    let other_edition = EditionInput {
        content_version: "22".repeat(32),
        ..edition()
    };
    create(
        other_edition,
        "section-1",
        "共同记录",
        Some("共同记录的别书笔记"),
    );
    let deleted_root = create(edition(), "section-1", "已经移除的原文", None);
    reply(&deleted_root, "共同记录的孤立回复");
    store
        .delete(&deleted_root.message_id, &deleted_root.revision_id)
        .unwrap();

    let query = |text: &str, section: Option<&str>| MessageSearch {
        edition_id: edition().content_version,
        text: text.into(),
        section: section.map(str::to_owned),
    };
    let hits = |text, section| {
        store
            .search_note_targets(query(text, section))
            .expect("search notes")
    };
    let local = hits("共同记录", Some("section-1"));
    let root_view = store.conversation(&root.conversation_id).unwrap();
    let root_source = root_view.messages[0].source.as_ref().unwrap();
    let tuples = local
        .iter()
        .map(|hit| {
            let target = hit.target.as_ref().unwrap();
            assert_eq!(target.root_message_id, root.message_id);
            assert_eq!(hit.conversation_id, root.conversation_id);
            (
                hit.message_id.as_str(),
                target.kind,
                target.version_id.as_str(),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        tuples.len(),
        3,
        "inherited quotation rows must not occupy the limit"
    );
    assert!(tuples.contains(&(
        earlier.message_id.as_str(),
        MessageSearchTargetKind::Message,
        earlier.revision_id.as_str(),
    )));
    assert!(tuples.contains(&(
        root.message_id.as_str(),
        MessageSearchTargetKind::Message,
        root.revision_id.as_str(),
    )));
    assert!(tuples.contains(&(
        root.message_id.as_str(),
        MessageSearchTargetKind::Source,
        root_source.id.as_str(),
    )));
    let whole = hits("共同记录", None);
    assert_eq!(whole.len(), 4);
    assert!(
        whole
            .iter()
            .any(|hit| hit.message_id == other_chapter.message_id)
    );
    assert_eq!(
        whole
            .iter()
            .filter(|hit| hit.target.as_ref().unwrap().kind == MessageSearchTargetKind::Source)
            .count(),
        1
    );
    assert!(whole.windows(2).all(|pair| {
        pair[0].target.as_ref().unwrap().updated_at >= pair[1].target.as_ref().unwrap().updated_at
    }));

    let short = hits("%_", None);
    assert_eq!(short.len(), 1);
    assert_eq!(
        short[0].target.as_ref().unwrap().kind,
        MessageSearchTargetKind::Source
    );
    assert_eq!(short[0].selected_text, "共同记录 %_");
    let legacy = store.search(query("%_", None)).expect("legacy search");
    assert_eq!(
        legacy.len(),
        200,
        "legacy caller still sees inherited quotations"
    );
    assert!(legacy.iter().all(|hit| hit.target.is_none()));

    let revised = store
        .revise(
            &earlier.message_id,
            &earlier.revision_id,
            Some("修订后的共同记录"),
        )
        .unwrap();
    let current = hits("共同记录", Some("section-1"));
    let hit = current
        .iter()
        .find(|hit| hit.message_id == earlier.message_id)
        .unwrap();
    assert_eq!(hit.text, "修订后的共同记录");
    assert_eq!(hit.target.as_ref().unwrap().version_id, revised.revision_id);
    store
        .delete(&earlier.message_id, &revised.revision_id)
        .unwrap();
    assert_eq!(hits("共同记录", Some("section-1")).len(), 2);
    store.delete(&root.message_id, &root.revision_id).unwrap();
    assert!(hits("共同记录", Some("section-1")).is_empty());
}

#[test]
fn reading_memory_recent_accepts_empty_and_whitespace_in_an_empty_store() {
    let root = TestRoot::new("reading-memory-empty");
    let store = MessageStore::open(&root.0).expect("open store");
    for query in ["", " \t\n\u{0085}\u{3000}"] {
        assert!(
            store
                .reading_memory_search(query)
                .expect("recent memory")
                .is_empty()
        );
    }
}

#[test]
fn reading_memory_recent_limits_and_orders_only_visible_messages_with_a_root_anchor() {
    let root = TestRoot::new("reading-memory-recent");
    let store = MessageStore::open(&root.0).expect("open store");
    let source = anchor();
    let create_root = || {
        store
            .create_root(RootMessageDraft {
                edition: edition(),
                anchor: source.clone(),
                snapshot: snapshot(),
                text: None,
            })
            .expect("create source-only root")
    };
    let reply_to = |root: &atha_backend::messages::CreatedRoot| {
        store
            .reply(ReplyDraft {
                conversation_id: root.conversation_id.clone(),
                reply_to_message_id: root.message_id.clone(),
                text: "一条回复".into(),
                rich_text: None,
                reference_ids: Vec::new(),
            })
            .expect("create reply")
    };
    let visible = create_root();
    let older = reply_to(&visible);
    let mut tied_ids: Vec<_> = (0..200).map(|_| reply_to(&visible).message_id).collect();
    let scoped_edition = EditionInput {
        content_version: "22".repeat(32),
        ..edition() // Same title and author, different content identity.
    };
    let mut scoped_source = source.clone();
    set_anchor_for_edition(&mut scoped_source, &scoped_edition, &source.selected_text);
    let older_annotation = store
        .create_root(RootMessageDraft {
            edition: scoped_edition.clone(),
            anchor: scoped_source,
            snapshot: snapshot(),
            text: None,
        })
        .expect("create the same-title edition");
    let scoped_reply = reply_to(&older_annotation);
    let deleted_reply = reply_to(&visible);
    store
        .delete(&deleted_reply.message_id, &deleted_reply.revision_id)
        .expect("delete reply");
    let deleted_root = create_root();
    let _ = reply_to(&deleted_root);
    store
        .delete(&deleted_root.message_id, &deleted_root.revision_id)
        .expect("delete root with a visible reply");
    let missing_anchor = create_root();
    let _ = reply_to(&missing_anchor);

    let connection = rusqlite::Connection::open(root.0.join("Messages/Messages.sqlite3"))
        .expect("open isolated fixture database");
    // Control ties and make excluded rows newer than every visible row.
    let fixture_time: i64 = connection
        .query_row("SELECT max(updated_at_ms) + 10 FROM message", [], |row| {
            row.get(0)
        })
        .expect("get fixture timestamp");
    connection
        .execute(
            "UPDATE message SET updated_at_ms = ?1 + CASE
                WHEN lower(hex(id)) = ?6 THEN -3
                WHEN lower(hex(id)) = ?5 THEN -2
                WHEN deleted_at_ms IS NOT NULL OR lower(hex(conversation_id)) <> ?2 THEN 3
                WHEN lower(hex(id)) = ?3 THEN 2
                WHEN lower(hex(id)) = ?4 THEN -1
                ELSE 0 END,
                deleted_at_ms = CASE WHEN deleted_at_ms IS NOT NULL THEN ?1 + 3 END",
            rusqlite::params![
                fixture_time,
                visible.conversation_id,
                visible.message_id,
                older.message_id,
                older_annotation.message_id,
                scoped_reply.message_id,
            ],
        )
        .expect("set deterministic fixture times");
    connection
        .execute(
            "UPDATE message SET current_source_anchor_id = NULL WHERE lower(hex(id)) = ?1",
            [&missing_anchor.message_id],
        )
        .expect("remove the third conversation's current root anchor");

    let recent = store.reading_memory_search("").expect("load recent memory");
    let from_whitespace = store
        .reading_memory_search(" \t\u{3000}")
        .expect("load recent memory for whitespace");
    assert_eq!(recent, from_whitespace);
    tied_ids.sort_unstable();
    assert_eq!(recent.len(), 200);
    assert_eq!(recent[0].message_id, visible.message_id);
    assert!(recent[0].text.is_empty(), "include source-only markings");
    assert_eq!(
        recent[1..]
            .iter()
            .map(|hit| &hit.message_id)
            .collect::<Vec<_>>(),
        tied_ids[..199].iter().collect::<Vec<_>>(),
    );
    assert!(recent[1..].iter().all(|hit| {
        hit.root_message_id == visible.message_id
            && hit.canonical_locator == source.canonical_locator
            && hit.updated_at < recent[0].updated_at
    }));
    for query in ["", "几", source.selected_text.as_str()] {
        let annotation_ids: Vec<_> = store
            .reading_memory_search_with(
                query,
                ReadingMemoryFilter::Annotation,
                ReadingMemorySort::Recent,
            )
            .expect("filter before the result limit")
            .into_iter()
            .map(|hit| hit.message_id)
            .collect();
        assert_eq!(
            annotation_ids,
            [
                visible.message_id.clone(),
                older_annotation.message_id.clone()
            ]
        );
        let cross_book = store
            .reading_memory_search_with(query, ReadingMemoryFilter::All, ReadingMemorySort::Recent)
            .expect("old entry point keeps its unscoped order");
        assert_eq!(cross_book.len(), 200);
        assert!(
            cross_book
                .iter()
                .all(|hit| hit.edition_id != scoped_edition.content_version)
        );
        assert_eq!(
            cross_book,
            store
                .reading_memory_search_scoped(
                    query,
                    ReadingMemoryFilter::All,
                    ReadingMemorySort::Recent,
                    None
                )
                .expect("omitted scope is equivalent")
        );
        let scoped = |filter, sort| {
            store
                .reading_memory_search_scoped(
                    query,
                    filter,
                    sort,
                    Some(&scoped_edition.content_version),
                )
                .expect("select the older edition before applying the limit")
                .into_iter()
                .map(|hit| hit.message_id)
                .collect::<Vec<_>>()
        };
        assert_eq!(
            scoped(ReadingMemoryFilter::All, ReadingMemorySort::Recent),
            [
                older_annotation.message_id.clone(),
                scoped_reply.message_id.clone()
            ],
        );
        assert_eq!(
            scoped(
                ReadingMemoryFilter::Conversation,
                ReadingMemorySort::Relevance
            ),
            [scoped_reply.message_id.clone()],
        );
    }
    let search_edition = |edition_id: &str| {
        store.reading_memory_search_scoped(
            "",
            ReadingMemoryFilter::All,
            ReadingMemorySort::Recent,
            Some(edition_id),
        )
    };
    assert!(
        search_edition(&"ff".repeat(32))
            .expect("valid but unknown edition")
            .is_empty()
    );
    assert_eq!(
        search_edition(&scoped_edition.title),
        Err(atha_backend::messages::MessageError::InvalidInput)
    );
    let conversation_hits = store
        .reading_memory_search_with(
            "",
            ReadingMemoryFilter::Conversation,
            ReadingMemorySort::Relevance,
        )
        .expect("select replies even with a source-only root");
    assert_eq!(
        conversation_hits
            .into_iter()
            .map(|hit| hit.message_id)
            .collect::<Vec<_>>(),
        tied_ids
    );
    for query in [" \t\u{3000}", "几", source.selected_text.as_str()] {
        let hits = store
            .reading_memory_search_with(
                query,
                ReadingMemoryFilter::Source,
                ReadingMemorySort::Recent,
            )
            .expect("project visible roots before the result limit");
        assert_eq!(hits.len(), 2, "200 newer replies do not crowd out a root");
        assert_eq!(hits[0].message_id, visible.message_id);
        assert_eq!(hits[1].message_id, older_annotation.message_id);
        assert!(hits.iter().all(|hit| hit.text.is_empty()));
    }
}

#[test]
fn reading_memory_source_search_uses_the_current_root_and_only_its_quote() {
    let profile = TestRoot::new("reading-memory-source");
    let store = MessageStore::open(&profile.0).expect("open store");
    let root = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("笔记专词和百分号 %".into()),
        })
        .expect("create root with a note");
    for text in ["第一条回复，带有 _", "第二条回复也提到盐痕"] {
        store
            .reply(ReplyDraft {
                conversation_id: root.conversation_id.clone(),
                reply_to_message_id: root.message_id.clone(),
                text: text.into(),
                rich_text: None,
                reference_ids: Vec::new(),
            })
            .expect("create reply");
    }
    let current_quote = r#"潮间带留下了"盐痕"%_\。"#;
    let mut current = anchor();
    set_anchor_text(&mut current, current_quote);
    let captured = store
        .source_captures(&root.message_id)
        .expect("original capture");
    let reselected = store
        .reselect(ReselectDraft {
            message_id: root.message_id.clone(),
            expected_source_id: captured[0].source.id.clone(),
            anchor: current.clone(),
            snapshot: snapshot_for(current_quote),
        })
        .expect("reselect root source");

    let search = |query| {
        store
            .reading_memory_search_with(
                query,
                ReadingMemoryFilter::Source,
                ReadingMemorySort::Relevance,
            )
            .expect("search only the original passage")
    };
    for term in ["", "盐痕", "潮间带", "\"盐痕\"", "%_", "\\"] {
        let hits = search(term);
        assert_eq!(hits.len(), 1, "one visible root for {term:?}");
        let hit = &hits[0];
        assert_eq!(hit.message_id, root.message_id);
        assert_eq!(hit.root_message_id, root.message_id);
        assert_eq!(hit.conversation_id, root.conversation_id);
        assert_eq!(hit.edition_id, edition().content_version);
        assert_eq!(hit.canonical_locator, current.canonical_locator);
        assert_eq!(hit.section, current.section);
        assert_eq!(hit.selected_text, current_quote);
        assert!(hit.text.is_empty(), "copy payload excludes notes");
    }
    for term in [
        "算术与几何",
        "笔",
        "笔记专词",
        "第一条回复",
        "%\\",
        "数学及其历史",
    ] {
        assert!(search(term).is_empty(), "not in the current quote: {term}");
    }
    let capture = store
        .source_captures(&search("潮间带")[0].root_message_id)
        .expect("use the same root to open snapshots");
    assert_eq!(
        capture
            .iter()
            .find(|capture| capture.current)
            .unwrap()
            .source
            .id,
        reselected.source_id
    );
    assert!(
        capture
            .iter()
            .any(|capture| capture.source.id == captured[0].source.id && !capture.current)
    );
    assert_eq!(store.reading_memory_search("潮间带").unwrap().len(), 3);
    assert_eq!(
        store.reading_memory_search("笔记专词").unwrap()[0].text,
        "笔记专词和百分号 %"
    );
    let wire_filter: ReadingMemoryFilter = serde_json::from_str(r#""source""#).unwrap();
    assert_eq!(wire_filter, ReadingMemoryFilter::Source);
}

#[test]
fn reading_memory_source_search_limits_the_sorted_root_projections() {
    let profile = TestRoot::new("reading-memory-source-limit");
    let store = MessageStore::open(&profile.0).expect("open store");
    let other_edition = EditionInput {
        content_version: "22".repeat(32),
        ..edition()
    };
    let bare = |quote, book: EditionInput| {
        let mut source = anchor();
        set_anchor_for_edition(&mut source, &book, quote);
        store
            .create_root(RootMessageDraft {
                edition: book,
                anchor: source,
                snapshot: snapshot_for(quote),
                text: None,
            })
            .expect("create source-only root")
            .message_id
    };
    let best = bare("潮间带", other_edition.clone());
    let mut tied: Vec<_> = (0..200)
        .map(|_| bare("原来是在这片潮间带观测水位", edition()))
        .collect();
    tied.sort();
    let db = rusqlite::Connection::open(profile.0.join("Messages/Messages.sqlite3")).unwrap();
    db.execute(
        "UPDATE message SET updated_at_ms = (SELECT max(created_at_ms) FROM message)
            + CASE WHEN lower(hex(id)) = ?1 THEN 0 ELSE 1 END",
        [&best],
    )
    .unwrap();
    let ids = |term, sort| {
        store
            .reading_memory_search_with(term, ReadingMemoryFilter::Source, sort)
            .expect("search original passages")
            .into_iter()
            .map(|hit| hit.message_id)
            .collect::<Vec<_>>()
    };
    assert_eq!(ids("", ReadingMemorySort::Relevance), tied);
    assert_eq!(ids("潮", ReadingMemorySort::Relevance), tied);
    assert_eq!(ids("潮间带", ReadingMemorySort::Recent), tied);
    for term in ["", "潮", "潮间带"] {
        let scoped = store
            .reading_memory_search_scoped(
                term,
                ReadingMemoryFilter::Source,
                ReadingMemorySort::Recent,
                Some(&other_edition.content_version),
            )
            .expect("restrict the original projection to its Edition before the limit");
        assert_eq!(scoped.len(), 1);
        assert_eq!(scoped[0].message_id, best);
        assert!(scoped[0].text.is_empty());
    }
    assert_eq!(
        ids("潮间带", ReadingMemorySort::Relevance),
        [vec![best], tied[..199].to_vec()].concat()
    );
}

#[test]
fn reading_memory_search_projects_cross_book_results_and_excludes_tombstones() {
    let root = TestRoot::new("reading-memory-search");
    let store = MessageStore::open(&root.0).expect("open store");
    let first = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("共同记忆的第一条笔记：100%_完成".into()),
        })
        .expect("create first root");
    let reply = store
        .reply(ReplyDraft {
            conversation_id: first.conversation_id.clone(),
            reply_to_message_id: first.message_id.clone(),
            text: "共同记忆的回复".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create reply");
    let other_edition = EditionInput {
        content_version: "22".repeat(32),
        title: "另一本文集".into(),
        authors: vec!["另一位作者".into()],
    };
    let mut other_anchor = anchor();
    other_anchor.section = "other-section".into();
    set_anchor_for_edition(&mut other_anchor, &other_edition, "共同记忆");
    let other = store
        .create_root(RootMessageDraft {
            edition: other_edition.clone(),
            anchor: other_anchor.clone(),
            snapshot: snapshot_for("共同记忆"),
            text: Some("共同记忆的第二条笔记".into()),
        })
        .expect("create other root");
    rusqlite::Connection::open(root.0.join("Messages/Messages.sqlite3"))
        .expect("open isolated fixture database")
        .execute(
            "UPDATE message SET updated_at_ms = (SELECT max(created_at_ms) + 1 FROM message)
             WHERE lower(hex(id)) = ?1",
            [&other.message_id],
        )
        .expect("make the other edition most recent");

    let hits = store
        .reading_memory_search("共同记忆")
        .expect("search all editions");
    assert_eq!(hits.len(), 3);
    assert_eq!(hits[0].edition_id, other_edition.content_version);
    assert_eq!(hits[0].title, other_edition.title);
    assert_eq!(hits[0].authors, other_edition.authors);
    assert_eq!(hits[0].root_message_id, other.message_id);
    assert_eq!(hits[0].canonical_locator, other_anchor.canonical_locator);
    let reply_hit = hits
        .iter()
        .find(|hit| hit.message_id == reply.message_id)
        .expect("reply hit");
    assert_eq!(reply_hit.root_message_id, first.message_id);
    assert_eq!(reply_hit.conversation_id, first.conversation_id);
    let recent = store
        .reading_memory_search("")
        .expect("recent across editions");
    assert_eq!(recent.len(), 3);
    assert_eq!(recent[0].edition_id, other_edition.content_version);
    assert!(
        recent[1..]
            .iter()
            .all(|hit| hit.edition_id == edition().content_version)
    );

    let short_hits = store.reading_memory_search(" \t共 ").expect("short search");
    assert_eq!(short_hits.len(), 3);
    assert_eq!(short_hits[0].message_id, other.message_id);
    let escaped_hits = store
        .reading_memory_search("%_")
        .expect("literal short search");
    assert_eq!(escaped_hits.len(), 1);
    assert_eq!(escaped_hits[0].message_id, first.message_id);

    rusqlite::Connection::open(root.0.join("Messages/Messages.sqlite3"))
        .expect("open fixture")
        .execute(
            "UPDATE message SET updated_at_ms = (SELECT max(updated_at_ms) + 1 FROM message)
             WHERE lower(hex(id)) = ?1",
            [&reply.message_id],
        )
        .expect("make the lower relevance reply newest");
    let relevant = store
        .reading_memory_search_with(
            "共同记忆",
            ReadingMemoryFilter::Conversation,
            ReadingMemorySort::Relevance,
        )
        .expect("filter without changing FTS order");
    assert_eq!(relevant[0].message_id, other.message_id);
    let newest = store
        .reading_memory_search_with(
            "共同记忆",
            ReadingMemoryFilter::Conversation,
            ReadingMemorySort::Recent,
        )
        .expect("sort FTS matches by recency");
    assert_eq!(newest[0].message_id, reply.message_id);

    store
        .delete(&other.message_id, &other.revision_id)
        .expect("delete other root");
    let after_root_delete = store
        .reading_memory_search("共同记忆")
        .expect("search after root deletion");
    assert_eq!(after_root_delete.len(), 2);
    assert!(
        after_root_delete
            .iter()
            .all(|hit| hit.edition_id == edition().content_version)
    );

    store
        .delete(&reply.message_id, &reply.revision_id)
        .expect("delete reply");
    let after_reply_delete = store
        .reading_memory_search("共同记忆")
        .expect("search after reply deletion");
    assert_eq!(after_reply_delete.len(), 1);
    assert_eq!(after_reply_delete[0].message_id, first.message_id);
    let recent = store
        .reading_memory_search(" ")
        .expect("load recent memory after deletion");
    assert_eq!(recent.len(), 1);
    assert_eq!(recent[0].message_id, first.message_id);
    assert!(
        store
            .reading_memory_search(&"界".repeat(256))
            .expect("accept 256 characters")
            .is_empty()
    );
    assert_eq!(
        store.reading_memory_search(&"界".repeat(257)),
        Err(atha_backend::messages::MessageError::InvalidInput)
    );
    assert_eq!(
        store.search(MessageSearch {
            edition_id: edition().content_version,
            text: " ".into(),
            section: None,
        }),
        Err(atha_backend::messages::MessageError::InvalidInput)
    );
}

#[test]
#[ignore = "seeds the isolated public fixture consumed by the Linux GUI gate"]
fn seeds_reading_memory_gui_fixture() {
    let data_root =
        PathBuf::from(std::env::var_os("ATHA_READING_MEMORY_GATE_ROOT").expect("memory gate root"));
    let repository = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let temporary = fs::canonicalize(repository.join(".tmp")).expect("resolve .tmp root");
    let resolved = fs::canonicalize(&data_root).expect("resolve memory gate root");
    assert!(resolved.starts_with(temporary));
    let content_version =
        std::env::var("ATHA_READING_MEMORY_GATE_EDITION").expect("memory gate edition");
    assert!(
        content_version.len() == 64
            && content_version
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
    );
    let section = std::env::var("ATHA_READING_MEMORY_GATE_SECTION").expect("memory gate section");
    assert!(!section.is_empty() && section.len() <= 256);
    if std::env::var("ATHA_READING_MEMORY_GATE_PICKER").as_deref() == Ok("1") {
        let library = atha_backend::reader::library::LocalLibrary::open(&data_root)
            .expect("open isolated library");
        let source = resolved.join("Zebra Shelf Sample.txt");
        fs::write(&source, "Untouched shelf sample for the memory picker.\n")
            .expect("write public picker sample");
        let book = library.import(&source).expect("import unread sample");
        assert_eq!(book.title, "Zebra Shelf Sample");
    }
    let store = MessageStore::open(data_root).expect("open memory gate store");
    let present_edition = EditionInput {
        content_version,
        title: "Atha FB2 Gate".into(),
        authors: vec!["Ada Lin".into()],
    };
    let mut historical_anchor = anchor();
    historical_anchor.section = section.clone();
    set_anchor_for_edition(&mut historical_anchor, &present_edition, "正文重点");
    let present = store
        .create_root(RootMessageDraft {
            edition: present_edition.clone(),
            anchor: historical_anchor,
            snapshot: snapshot_for("正文重点"),
            text: Some("公共记忆中的可跳转笔记".into()),
        })
        .expect("create present memory");
    let present_reply = store
        .reply(ReplyDraft {
            conversation_id: present.conversation_id.clone(),
            reply_to_message_id: present.message_id.clone(),
            text: "这条最近回应应出现在笔记索引中".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create present memory reply");
    store
        .reply(ReplyDraft {
            conversation_id: present.conversation_id.clone(),
            reply_to_message_id: present_reply.message_id,
            text: "这条回复用于验证消息之间的回应关系".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create nested present memory reply");
    let original = store
        .source_captures(&present.message_id)
        .expect("read present source");
    let mut current_anchor = anchor();
    current_anchor.section = section.clone();
    set_anchor_at(&mut current_anchor, &present_edition, "第二节正文", 0);
    store
        .reselect(ReselectDraft {
            message_id: present.message_id,
            expected_source_id: original[0].source.id.clone(),
            anchor: current_anchor,
            snapshot: snapshot_for("第二节正文"),
        })
        .expect("create historical source version");

    if let Ok(bulk_section) = std::env::var("ATHA_READING_MEMORY_GATE_BULK_SECTION") {
        let mut source = anchor();
        source.section = section;
        let mut highlights = Vec::new();
        for (quote, offset) in [("节正文", 2), ("正文", 10)] {
            set_anchor_at(&mut source, &present_edition, quote, offset);
            let highlight = store
                .create_root(RootMessageDraft {
                    edition: present_edition.clone(),
                    anchor: source.clone(),
                    snapshot: snapshot_for(quote),
                    text: None,
                })
                .expect("create chapter highlight");
            highlights.push(highlight);
        }
        store
            .reply(ReplyDraft {
                conversation_id: highlights[0].conversation_id.clone(),
                reply_to_message_id: highlights[0].message_id.clone(),
                text: "重叠选区中的回复".into(),
                rich_text: None,
                reference_ids: Vec::new(),
            })
            .expect("make the middle highlight most recently updated");
        source.section = bulk_section;
        set_anchor_at(&mut source, &present_edition, "正文重点", 0);
        let timestamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64
            + 1;
        store
            .import_legacy_annotations(LegacyImport {
                edition: present_edition.clone(),
                source_key: "atha.reader.annotations.memory-scale.v1".into(),
                record_hash: "33".repeat(32),
                items: (0..1000)
                    .map(|i| LegacyAnnotationInput {
                        id: format!("highlight-{i}"),
                        anchor: source.clone(),
                        note: None,
                        created_at: timestamp,
                        updated_at: timestamp,
                        deleted_at: None,
                    })
                    .collect(),
            })
            .expect("import newer highlights");
        let recent = store
            .roots(&present_edition.content_version, None)
            .expect("read bounded root list");
        assert_eq!(recent.len(), 1000);
        assert!(
            recent
                .iter()
                .all(|root| root.source.selected_text == "正文重点")
        );
    }

    let missing_edition = EditionInput {
        content_version: "33".repeat(32),
        title: present_edition.title.clone(),
        authors: vec!["公共作者".into()],
    };
    let mut missing_anchor = anchor();
    missing_anchor.section = "missing-section".into();
    set_anchor_for_edition(&mut missing_anchor, &missing_edition, "缺失原书引用");
    store
        .create_root(RootMessageDraft {
            edition: missing_edition,
            anchor: missing_anchor,
            snapshot: snapshot_for("缺失原书引用"),
            text: Some("公共记忆中的缺书笔记".into()),
        })
        .expect("create missing memory");
}

#[test]
fn source_snapshot_resources_are_content_addressed_and_retrievable() {
    let root = TestRoot::new("message-snapshot-resource");
    let store = MessageStore::open(&root.0).expect("open store");
    let mut captured = snapshot();
    captured.fragment_html = "<p>算术与几何<img src=\"images/formula.png\"></p>".into();
    captured.resources.push(SnapshotResourceInput {
        path: "images/formula.png".into(),
        media_type: "image/png".into(),
        bytes: b"safe local image".to_vec(),
    });

    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: captured,
            text: None,
        })
        .expect("create source snapshot");
    let captures = store
        .source_captures(&created.message_id)
        .expect("load captures");
    let resource = store
        .read_snapshot_resource(&captures[0].source.id, "images/formula.png")
        .expect("read snapshot resource");

    assert_eq!(captures.len(), 1);
    assert!(captures[0].current);
    assert_eq!(
        captures[0].snapshot.fragment_html,
        "<p>算术与几何<img src=\"images/formula.png\"></p>"
    );
    assert_eq!(captures[0].snapshot.resources.len(), 1);
    assert_eq!(captures[0].snapshot.resources[0].content_hash.len(), 64);
    assert_eq!(resource.media_type, "image/png");
    assert_eq!(resource.bytes, b"safe local image");

    let source_id = captures[0].source.id.clone();
    let asset = root
        .0
        .join("Messages/Assets")
        .join(&captures[0].snapshot.resources[0].content_hash);
    let linked_asset = root.0.join("linked-asset");
    fs::write(&linked_asset, b"safe local image").expect("write linked asset");
    fs::remove_file(&asset).expect("remove original asset");
    link_file(&linked_asset, &asset);
    assert!(!store.health().expect("corrupt health").integrity);
    assert_eq!(
        store.read_snapshot_resource(&source_id, "images/formula.png"),
        Err(atha_backend::messages::MessageError::CorruptData)
    );
    let archive = root.0.join("linked-resource-export.zip");
    assert_eq!(
        store.export_edition(&edition().content_version, &archive),
        Err(atha_backend::messages::MessageError::CorruptData)
    );
    assert!(!archive.exists());
    drop(store);

    let reopened = MessageStore::open(&root.0).expect("reopen corrupt store");
    assert!(asset.is_file());
    assert_eq!(
        reopened.read_snapshot_resource(&source_id, "images/formula.png"),
        Err(atha_backend::messages::MessageError::CorruptData)
    );
}

#[test]
fn message_store_rejects_linked_assets_directory() {
    let root = TestRoot::new("message-linked-assets-directory");
    let messages = root.0.join("Messages");
    let outside = root.0.join("outside-assets");
    let assets = messages.join("Assets");
    fs::create_dir_all(&messages).expect("create messages directory");
    fs::create_dir_all(&outside).expect("create outside assets directory");
    link_directory(&outside, &assets);

    assert!(matches!(
        MessageStore::open(&root.0),
        Err(atha_backend::messages::MessageError::InvalidRoot)
    ));
    remove_directory_link(&assets);
}

#[test]
fn source_snapshot_rejects_active_markup_unbound_assets_and_wrong_edition() {
    let root = TestRoot::new("message-snapshot-validation");
    let store = MessageStore::open(&root.0).expect("open store");
    for fragment_html in [
        "<script>alert(1)</script>",
        "<p onclick=\"alert(1)\">算术与几何</p>",
        "<img src=\"images/missing.png\">",
    ] {
        let mut invalid = snapshot();
        invalid.fragment_html = fragment_html.into();
        assert_eq!(
            store.create_root(RootMessageDraft {
                edition: edition(),
                anchor: anchor(),
                snapshot: invalid,
                text: None,
            }),
            Err(atha_backend::messages::MessageError::InvalidInput)
        );
    }
    for change in [
        |snapshot: &mut SourceSnapshotInput| snapshot.presentation_json = "{}".into(),
        |snapshot: &mut SourceSnapshotInput| {
            snapshot.book_css = "p { background: url(images/a.png); }".into()
        },
        |snapshot: &mut SourceSnapshotInput| {
            snapshot.user_css = "p { background: image-set('a.png' 1x); }".into()
        },
        |snapshot: &mut SourceSnapshotInput| {
            snapshot.book_css = "p { background: src('a.png'); }".into()
        },
        |snapshot: &mut SourceSnapshotInput| {
            snapshot.book_css = "p { background: image('a.png'); }".into()
        },
        |snapshot: &mut SourceSnapshotInput| {
            snapshot.book_css = r"p { background: u\72l('a.png'); }".into()
        },
        |snapshot: &mut SourceSnapshotInput| snapshot.user_css = "x".repeat(65_537),
    ] {
        let mut invalid = snapshot();
        change(&mut invalid);
        assert_eq!(
            store.create_root(RootMessageDraft {
                edition: edition(),
                anchor: anchor(),
                snapshot: invalid,
                text: None,
            }),
            Err(atha_backend::messages::MessageError::InvalidInput)
        );
    }
    let mut wrong_edition = edition();
    wrong_edition.content_version = "22".repeat(32);
    assert_eq!(
        store.create_root(RootMessageDraft {
            edition: wrong_edition,
            anchor: anchor(),
            snapshot: snapshot(),
            text: None,
        }),
        Err(atha_backend::messages::MessageError::InvalidInput)
    );
}

#[test]
fn source_snapshot_accepts_current_font_size_range() {
    let root = TestRoot::new("message-snapshot-font-size");
    let store = MessageStore::open(&root.0).expect("open store");
    for font_size in [16, 19, 40] {
        let mut candidate = snapshot();
        candidate.presentation_json = format!(
            r#"{{"schema":1,"theme":"paper","brightness":100,"fontSize":{font_size},"fontFamily":"book","density":"standard"}}"#
        );
        store
            .create_root(RootMessageDraft {
                edition: edition(),
                anchor: anchor(),
                snapshot: candidate,
                text: None,
            })
            .expect("accept current font size");
    }
    for font_size in [15, 41] {
        let mut candidate = snapshot();
        candidate.presentation_json = format!(
            r#"{{"schema":1,"theme":"paper","brightness":100,"fontSize":{font_size},"fontFamily":"book","density":"standard"}}"#
        );
        assert_eq!(
            store.create_root(RootMessageDraft {
                edition: edition(),
                anchor: anchor(),
                snapshot: candidate,
                text: None,
            }),
            Err(atha_backend::messages::MessageError::InvalidInput)
        );
    }
}

#[test]
fn reselect_switches_the_current_source_without_rewriting_old_captures() {
    let root = TestRoot::new("message-reselect");
    let store = MessageStore::open(&root.0).expect("open store");
    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("关联两处内容".into()),
        })
        .expect("create root");
    let original = store
        .source_captures(&created.message_id)
        .expect("load original");
    let mut replacement_anchor = anchor();
    replacement_anchor.section = "section-2".into();
    set_anchor_text(&mut replacement_anchor, "代数结构");
    let mut replacement_snapshot = snapshot();
    replacement_snapshot.fragment_html = "<p>代数结构</p>".into();

    let replacement = store
        .reselect(ReselectDraft {
            message_id: created.message_id.clone(),
            expected_source_id: original[0].source.id.clone(),
            anchor: replacement_anchor,
            snapshot: replacement_snapshot,
        })
        .expect("reselect source");
    let captures = store
        .source_captures(&created.message_id)
        .expect("load captures");
    let conversation = store
        .conversation(&created.conversation_id)
        .expect("load conversation");

    assert_eq!(captures.len(), 2);
    assert!(!captures[0].current);
    assert_eq!(captures[0].source.selected_text, "算术与几何");
    assert!(captures[1].current);
    assert_eq!(captures[1].source.id, replacement.source_id);
    assert_eq!(captures[1].snapshot.fragment_html, "<p>代数结构</p>");
    assert_eq!(
        conversation.messages[0]
            .source
            .as_ref()
            .expect("current source")
            .selected_text,
        "代数结构"
    );
}

#[test]
fn reopening_the_same_edition_restores_the_message_conversation() {
    let root = TestRoot::new("message-reopen");
    let store = MessageStore::open(&root.0).expect("open store");
    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: None,
        })
        .expect("create highlight");
    store
        .revise(
            &created.message_id,
            &created.revision_id,
            Some("重启后保留的笔记"),
        )
        .expect("add note");
    store
        .reply(ReplyDraft {
            conversation_id: created.conversation_id.clone(),
            reply_to_message_id: created.message_id.clone(),
            text: "重启后保留的回复".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("add reply");
    let original = store
        .source_captures(&created.message_id)
        .expect("load source");
    let mut replacement_anchor = anchor();
    set_anchor_text(&mut replacement_anchor, "勾股定理");
    store
        .reselect(ReselectDraft {
            message_id: created.message_id.clone(),
            expected_source_id: original[0].source.id.clone(),
            anchor: replacement_anchor,
            snapshot: snapshot_for("勾股定理"),
        })
        .expect("reselect source");
    drop(store);

    let reopened = MessageStore::open(&root.0).expect("reopen store");
    let conversation = reopened
        .conversation(&created.conversation_id)
        .expect("restore conversation");
    let captures = reopened
        .source_captures(&created.message_id)
        .expect("restore captures");

    assert_eq!(conversation.messages.len(), 2);
    assert_eq!(conversation.messages[0].text, "重启后保留的笔记");
    assert_eq!(conversation.messages[1].text, "重启后保留的回复");
    assert_eq!(
        conversation.messages[0]
            .source
            .as_ref()
            .expect("current source")
            .selected_text,
        "勾股定理"
    );
    assert_eq!(captures.len(), 2);
}

#[test]
fn legacy_annotation_import_is_atomic_and_idempotent() {
    let root = TestRoot::new("message-legacy-import");
    let store = MessageStore::open(&root.0).expect("open store");
    let input = LegacyImport {
        edition: edition(),
        source_key: "atha.reader.annotations.math-history.v1".into(),
        record_hash: "33".repeat(32),
        items: vec![
            LegacyAnnotationInput {
                id: "highlight-1".into(),
                anchor: anchor(),
                note: None,
                created_at: 100,
                updated_at: 100,
                deleted_at: None,
            },
            LegacyAnnotationInput {
                id: "note-2".into(),
                anchor: anchor(),
                note: Some("旧版笔记".into()),
                created_at: 200,
                updated_at: 300,
                deleted_at: Some(400),
            },
        ],
    };

    let mut invalid = input.clone();
    invalid.items[1].anchor.content_hash = "00".repeat(32);
    assert_eq!(
        store.import_legacy_annotations(invalid),
        Err(atha_backend::messages::MessageError::InvalidInput)
    );

    let imported = store
        .import_legacy_annotations(input.clone())
        .expect("import legacy annotations");
    let repeated = store
        .import_legacy_annotations(input.clone())
        .expect("repeat legacy import");
    let active = store
        .conversation(&imported.items[0].conversation_id)
        .expect("load active import");
    let deleted = store
        .conversation(&imported.items[1].conversation_id)
        .expect("load deleted import");

    assert_eq!(imported.imported, 2);
    assert!(!imported.already_complete);
    assert_eq!(repeated.imported, 0);
    assert!(repeated.already_complete);
    assert_eq!(repeated.items, imported.items);
    assert!(!active.messages[0].deleted);
    assert_eq!(active.messages[0].kind, "source-only");
    assert!(deleted.messages[0].deleted);
    assert_eq!(
        store
            .revisions(&imported.items[1].message_id)
            .expect("load imported revision")[0]
            .text,
        "旧版笔记"
    );

    let archive = root.0.join("legacy.atha-backup");
    store
        .create_backup(&archive)
        .expect("backup imported legacy state");
    store
        .restore_backup(&archive)
        .expect("restore imported legacy state");
    assert!(
        store
            .import_legacy_annotations(input)
            .expect("repeat restored legacy import")
            .already_complete
    );
}

#[test]
fn database_migrations_and_required_capabilities_are_verified_on_open() {
    let root = TestRoot::new("message-database-health");
    let first = MessageStore::open(&root.0).expect("open empty database");
    let health = first.health().expect("database health");
    drop(first);
    MessageStore::open(&root.0).expect("repeat open");

    assert_eq!(health.schema_version, 2);
    assert!(health.foreign_keys);
    assert!(health.fts5);
    assert!(health.integrity);

    let future = TestRoot::new("message-future-database");
    let database_root = future.0.join("Messages");
    fs::create_dir_all(&database_root).expect("create database root");
    let connection = rusqlite::Connection::open(database_root.join("Messages.sqlite3"))
        .expect("open future database");
    connection
        .pragma_update(None, "user_version", 999)
        .expect("set future version");
    drop(connection);
    assert!(matches!(
        MessageStore::open(&future.0),
        Err(atha_backend::messages::MessageError::FutureDatabase)
    ));
}

#[test]
fn outbox_failure_recovers_snapshot_assets_on_reopen() {
    let root = TestRoot::new("message-outbox-rollback");
    let store = MessageStore::open(&root.0).expect("open store");
    let database = root.0.join("Messages/Messages.sqlite3");
    let connection = rusqlite::Connection::open(&database).expect("open fault injector");
    connection
        .execute_batch(
            "CREATE TRIGGER fail_message_outbox BEFORE INSERT ON outbox_event
             BEGIN SELECT RAISE(ABORT, 'forced outbox failure'); END;",
        )
        .expect("install outbox fault");
    drop(connection);
    let mut failed_anchor = anchor();
    set_anchor_text(&mut failed_anchor, "事务回滚原文");
    let resource_bytes = b"orphaned snapshot resource".to_vec();
    let asset_name = text_hash("orphaned snapshot resource");
    let assets = root.0.join("Messages/Assets");
    let asset = assets.join(&asset_name);
    let temporary = assets.join(".atha-asset-interrupted.tmp");
    let unknown = assets.join("leave-me-alone");
    let mut failed_snapshot = snapshot_for("事务回滚原文");
    failed_snapshot.fragment_html =
        "<p>事务回滚原文<img src=\"images/interrupted.png\"></p>".into();
    failed_snapshot.resources.push(SnapshotResourceInput {
        path: "images/interrupted.png".into(),
        media_type: "image/png".into(),
        bytes: resource_bytes.clone(),
    });

    assert_eq!(
        store.create_root(RootMessageDraft {
            edition: edition(),
            anchor: failed_anchor.clone(),
            snapshot: failed_snapshot,
            text: Some("不能留下来的笔记".into()),
        }),
        Err(atha_backend::messages::MessageError::Database)
    );
    assert!(asset.is_file());
    fs::write(&asset, b"truncated").expect("simulate interrupted final asset");
    fs::write(&temporary, b"partial").expect("simulate interrupted temporary asset");
    fs::write(&unknown, b"not managed by Atha").expect("write unknown asset file");
    drop(store);

    let store = MessageStore::open(&root.0).expect("recover store");
    assert!(!asset.exists());
    assert!(!temporary.exists());
    assert!(unknown.is_file());
    let connection = rusqlite::Connection::open(database).expect("reopen fault injector");
    connection
        .execute_batch("DROP TRIGGER fail_message_outbox;")
        .expect("remove outbox fault");
    drop(connection);
    let matches = store
        .search(MessageSearch {
            edition_id: edition().content_version,
            text: "不能留下来的笔记".into(),
            section: None,
        })
        .expect("search rolled back fact");

    assert!(matches.is_empty());

    let mut recovered_snapshot = snapshot_for("事务回滚原文");
    recovered_snapshot.fragment_html =
        "<p>事务回滚原文<img src=\"images/interrupted.png\"></p>".into();
    recovered_snapshot.resources.push(SnapshotResourceInput {
        path: "images/interrupted.png".into(),
        media_type: "image/png".into(),
        bytes: resource_bytes.clone(),
    });
    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: failed_anchor,
            snapshot: recovered_snapshot,
            text: Some("重试后的笔记".into()),
        })
        .expect("retry recovered snapshot");
    let captures = store
        .source_captures(&created.message_id)
        .expect("load recovered capture");
    assert_eq!(
        store
            .read_snapshot_resource(&captures[0].source.id, "images/interrupted.png")
            .expect("read recovered resource")
            .bytes,
        resource_bytes
    );
    assert!(store.health().expect("recovered health").integrity);
    drop(store);

    let reopened = MessageStore::open(&root.0).expect("reopen recovered store");
    assert!(unknown.is_file());
    assert!(reopened.health().expect("reopened health").integrity);
}

#[test]
fn edition_export_is_self_contained_and_passes_public_inspection() {
    let root = TestRoot::new("message-export");
    let store = MessageStore::open(&root.0).expect("open store");
    let mut first_snapshot = snapshot();
    first_snapshot.fragment_html = "<p>算术与几何<img src=\"images/proof.png\"></p>".into();
    first_snapshot.resources.push(SnapshotResourceInput {
        path: "images/proof.png".into(),
        media_type: "image/png".into(),
        bytes: b"exported image".to_vec(),
    });
    let first = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: first_snapshot,
            text: Some("第一版笔记".into()),
        })
        .expect("create first");
    store
        .revise(&first.message_id, &first.revision_id, Some("第二版笔记"))
        .expect("revise first");
    let mut second_anchor = anchor();
    set_anchor_text(&mut second_anchor, "数学证明");
    let second = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: second_anchor,
            snapshot: snapshot_for("数学证明"),
            text: None,
        })
        .expect("create second");
    let second_reply = store
        .reply(ReplyDraft {
            conversation_id: second.conversation_id.clone(),
            reply_to_message_id: second.message_id.clone(),
            text: "另一条标注的首层回复".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create first nested reply");
    let nested_reply = store
        .reply(ReplyDraft {
            conversation_id: second.conversation_id.clone(),
            reply_to_message_id: second_reply.message_id,
            text: "另一条标注的二层回复".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create second nested reply");
    store
        .reply(ReplyDraft {
            conversation_id: first.conversation_id.clone(),
            reply_to_message_id: first.message_id.clone(),
            text: "引用另一条标注".into(),
            rich_text: None,
            reference_ids: vec![nested_reply.message_id],
        })
        .expect("create referenced reply");
    let mut unrelated_anchor = anchor();
    set_anchor_text(&mut unrelated_anchor, "无关章节");
    store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: unrelated_anchor,
            snapshot: snapshot_for("无关章节"),
            text: Some("不应进入单对话导出".into()),
        })
        .expect("create unrelated conversation");
    let archive = root.0.join("math-history.atha-messages.zip");
    let conversation_archive = root.0.join("conversation.atha-messages.zip");

    store
        .export_edition(&edition().content_version, &archive)
        .expect("export edition");
    store
        .export_conversation(&first.conversation_id, &conversation_archive)
        .expect("export conversation");
    let inspected = MessageStore::inspect_export(&archive).expect("inspect export");
    let conversation_inspected =
        MessageStore::inspect_export(&conversation_archive).expect("inspect conversation export");

    assert_eq!(inspected.edition_id, edition().content_version);
    assert_eq!(inspected.conversations, 3);
    assert_eq!(inspected.messages, 6);
    assert_eq!(inspected.revisions, 7);
    assert_eq!(inspected.sources, 3);
    assert_eq!(inspected.snapshots, 3);
    assert_eq!(inspected.relationships, 1);
    assert_eq!(inspected.resources, 1);
    assert_eq!(conversation_inspected.conversations, 2);
    assert_eq!(conversation_inspected.messages, 5);
    assert_eq!(conversation_inspected.relationships, 1);
    assert_eq!(conversation_inspected.resources, 1);
    assert!(
        !String::from_utf8_lossy(&fs::read(archive).expect("read export"))
            .contains(root.0.to_string_lossy().as_ref())
    );

    for corruption in [
        "revision",
        "snapshot",
        "source",
        "relationship",
        "root-parent",
        "reply-cycle",
        "reply-source",
        "parent-reference",
    ] {
        let tampered = root.0.join(format!("tampered-{corruption}.zip"));
        tamper_export_manifest(
            &conversation_archive,
            &tampered,
            |manifest| match corruption {
                "revision" => manifest["revisions"][0]["content"]["schema"] = 9.into(),
                "snapshot" => manifest["snapshots"][0]["presentation"]["theme"] = "system".into(),
                "source" => manifest["sources"][0]["contentHash"] = "00".repeat(32).into(),
                "relationship" => manifest["relationships"][0]["kind"] = "recursive".into(),
                "root-parent" => {
                    let root = manifest["messages"]
                        .as_array_mut()
                        .expect("messages")
                        .iter_mut()
                        .find(|message| message["replyToMessageId"].is_null())
                        .expect("root message");
                    let id = root["id"].clone();
                    root["replyToMessageId"] = id;
                }
                "reply-cycle" => {
                    let reply = manifest["messages"]
                        .as_array_mut()
                        .expect("messages")
                        .iter_mut()
                        .find(|message| !message["replyToMessageId"].is_null())
                        .expect("reply message");
                    let id = reply["id"].clone();
                    reply["replyToMessageId"] = id;
                }
                "reply-source" => {
                    let reply_id = manifest["messages"]
                        .as_array()
                        .expect("messages")
                        .iter()
                        .find(|message| !message["replyToMessageId"].is_null())
                        .expect("reply message")["id"]
                        .clone();
                    let mut source = manifest["sources"][0].clone();
                    source["id"] = "ab".repeat(16).into();
                    source["messageId"] = reply_id;
                    manifest["sources"]
                        .as_array_mut()
                        .expect("sources")
                        .push(source);
                }
                "parent-reference" => {
                    let source_id = manifest["relationships"][0]["sourceMessageId"].clone();
                    let parent_id = manifest["messages"]
                        .as_array()
                        .expect("messages")
                        .iter()
                        .find(|message| message["id"] == source_id)
                        .expect("relationship source")["replyToMessageId"]
                        .clone();
                    manifest["relationships"][0]["targetMessageId"] = parent_id;
                }
                _ => unreachable!(),
            },
        );
        assert_eq!(
            MessageStore::inspect_export(&tampered),
            Err(atha_backend::messages::MessageError::InvalidExport),
            "accepts tampered {corruption}"
        );
    }
}

#[test]
fn edition_roots_are_a_single_section_filterable_projection() {
    let root = TestRoot::new("message-roots");
    let store = MessageStore::open(&root.0).expect("open store");
    let first = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("第一章笔记".into()),
        })
        .expect("create first");
    let mut second_anchor = anchor();
    second_anchor.section = "section-2".into();
    set_anchor_text(&mut second_anchor, "第二章原文");
    store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: second_anchor,
            snapshot: snapshot_for("第二章原文"),
            text: None,
        })
        .expect("create second");
    std::thread::sleep(std::time::Duration::from_millis(2));
    store
        .reply(ReplyDraft {
            conversation_id: first.conversation_id.clone(),
            reply_to_message_id: first.message_id.clone(),
            text: "回复不应成为根消息列表项".into(),
            rich_text: None,
            reference_ids: Vec::new(),
        })
        .expect("create reply");

    let all = store
        .roots(&edition().content_version, None)
        .expect("list roots");
    let section = store
        .roots(&edition().content_version, Some("section-2"))
        .expect("filter roots");
    let conversations = store
        .conversations(&edition().content_version, None)
        .expect("list conversations");
    let first_section = store
        .conversations(&edition().content_version, Some("section-1"))
        .expect("filter conversations");

    assert_eq!(all.len(), 2);
    assert_eq!(all[0].conversation_id, first.conversation_id);
    assert_eq!(section.len(), 1);
    assert_eq!(section[0].kind, "source-only");
    assert_eq!(section[0].source.selected_text, "第二章原文");
    assert_eq!(conversations.len(), 2);
    assert_eq!(first_section.len(), 1);
    assert_eq!(first_section[0].id, first.conversation_id);
    assert_eq!(first_section[0].messages.len(), 2);
}

#[test]
fn automatic_reanchor_updates_only_the_current_locator() {
    let root = TestRoot::new("message-reanchor");
    let store = MessageStore::open(&root.0).expect("open store");
    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: None,
        })
        .expect("create root");
    let before = store
        .source_captures(&created.message_id)
        .expect("load source");
    let replacement = r#"{"schema":1,"contentVersion":"1111111111111111111111111111111111111111111111111111111111111111","start":{"section":"section-1","offset":20},"end":{"section":"section-1","offset":25}}"#;

    store
        .reanchor_source(
            &before[0].source.id,
            &before[0].source.canonical_locator,
            replacement,
        )
        .expect("update current locator");
    let after = store
        .source_captures(&created.message_id)
        .expect("reload source");

    assert_eq!(after.len(), 1);
    assert_eq!(after[0].source.original_locator, anchor().canonical_locator);
    assert_eq!(after[0].source.canonical_locator, replacement);
    assert_eq!(after[0].snapshot.fragment_html, snapshot().fragment_html);
    assert_eq!(
        store.reanchor_source(
            &after[0].source.id,
            &before[0].source.canonical_locator,
            &anchor().canonical_locator,
        ),
        Err(atha_backend::messages::MessageError::RevisionConflict)
    );
}

#[test]
fn rich_text_is_validated_and_keeps_a_plain_projection() {
    let root = TestRoot::new("message-rich-text");
    let store = MessageStore::open(&root.0).expect("open store");
    let created = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: None,
        })
        .expect("create root");
    let document = serde_json::json!({
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [
                {"type": "text", "marks": [{"type": "bold"}], "text": "第一行"}
            ]},
            {"type": "paragraph", "content": [
                {"type": "text", "marks": [{"type": "link", "attrs": {
                    "href": "https://example.com", "target": null,
                    "rel": "noopener noreferrer", "class": null, "title": null
                }}], "text": "第二行"}
            ]}
        ]
    });

    store
        .revise_rich(
            &created.message_id,
            &created.revision_id,
            RichTextInput {
                schema: 1,
                document,
            },
        )
        .expect("revise with rich text");
    let conversation = store
        .conversation(&created.conversation_id)
        .expect("read conversation");

    assert_eq!(conversation.messages[0].text, "第一行\n第二行");
    assert!(conversation.messages[0].content_json.contains("richText"));
    assert_eq!(
        store.revise_rich(
            &created.message_id,
            &conversation.messages[0].revision_id,
            RichTextInput {
                schema: 1,
                document: serde_json::json!({
                    "type": "doc",
                    "content": [{"type": "paragraph", "content": [{
                        "type": "text",
                        "marks": [{"type": "link", "attrs": {"href": "javascript:alert(1)"}}],
                        "text": "危险链接"
                    }]}]
                }),
            },
        ),
        Err(atha_backend::messages::MessageError::InvalidInput)
    );
}

#[test]
fn reader_and_theme_css_pass_snapshot_validation_without_host_rules() {
    let styles_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../reader/app/src/styles");
    let reader_css =
        fs::read_to_string(styles_dir.join("book-reader.css")).expect("read book-reader.css");
    let theme_css =
        fs::read_to_string(styles_dir.join("book-theme.css")).expect("read book-theme.css");

    for (name, css) in [
        ("book-reader.css", &reader_css),
        ("book-theme.css", &theme_css),
    ] {
        assert!(!css.contains(":host"), "{name} must not contain :host");
        assert!(!css.contains("::part"), "{name} must not contain ::part");
        assert!(
            !css.contains("::slotted"),
            "{name} must not contain ::slotted"
        );
    }

    let root = TestRoot::new("snapshot-real-css");
    let store = MessageStore::open(&root.0).expect("open store");
    let mut real_snapshot = snapshot();
    real_snapshot.reader_css = format!("{reader_css}\n{theme_css}");
    store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: real_snapshot,
            text: Some("笔记".into()),
        })
        .expect("real reader CSS snapshot must succeed");
}

#[test]
fn rich_root_is_one_initial_revision_and_invalid_input_leaves_no_root() {
    let root = TestRoot::new("atomic-rich-root");
    let store = MessageStore::open(&root.0).unwrap();
    let make_draft = || RootMessageDraft {
        edition: edition(),
        anchor: anchor(),
        snapshot: snapshot(),
        text: Some("first note".into()),
    };
    let mut rich = RichTextInput {
        schema: 0,
        document: serde_json::json!({"type":"doc","content":[{"type":"paragraph","content":[
            {"type":"text","marks":[{"type":"bold"}],"text":"first note"}
        ]}]}),
    };
    assert!(
        store
            .create_root_with_content(make_draft(), Some(&rich))
            .is_err()
    );
    assert!(
        store
            .roots(&edition().content_version, None)
            .unwrap()
            .is_empty()
    );
    rich.schema = 1;
    let created = store
        .create_root_with_content(make_draft(), Some(&rich))
        .unwrap();
    drop(store);
    let store = MessageStore::open(&root.0).unwrap();
    assert_eq!(
        store.roots(&edition().content_version, None).unwrap().len(),
        1
    );
    assert_eq!(store.revisions(&created.message_id).unwrap().len(), 1);
    let conversation = store.conversation(&created.conversation_id).unwrap();
    let msg = &conversation.messages[0];
    assert_eq!(msg.revision_id, created.revision_id);
    assert_eq!(msg.text, "first note");
    let saved: serde_json::Value = serde_json::from_str(&msg.content_json).unwrap();
    assert_eq!(saved["richText"]["document"], rich.document);
}

#[test]
#[ignore]
fn measure_large_message_library() {
    use std::time::Instant;
    let root = TestRoot::new("large-messages");
    let store = MessageStore::open(&root.0).unwrap();
    let thread = store
        .create_root(RootMessageDraft {
            edition: edition(),
            anchor: anchor(),
            snapshot: snapshot(),
            text: Some("长对话".into()),
        })
        .unwrap();
    for i in 0..2000 {
        store
            .reply(ReplyDraft {
                conversation_id: thread.conversation_id.clone(),
                reply_to_message_id: thread.message_id.clone(),
                text: format!("第{i}条回复"),
                rich_text: None,
                reference_ids: vec![],
            })
            .unwrap();
    }
    for n in 1..=50 {
        let mut version = edition();
        version.content_version = format!("{n:064x}");
        let mut source = anchor();
        set_anchor_for_edition(&mut source, &version, "大书库检索");
        for start in [0, 1000] {
            store
                .import_legacy_annotations(LegacyImport {
                    edition: version.clone(),
                    source_key: format!("atha.reader.annotations.large-{n}-{start}.v1"),
                    record_hash: format!("{n:064x}"),
                    items: (start..start + 1000)
                        .map(|i| LegacyAnnotationInput {
                            id: format!("item-{n}-{i}"),
                            anchor: source.clone(),
                            note: Some(format!("学习记录 {n}-{i}")),
                            created_at: 1700000000000 + i,
                            updated_at: 1700000000000 + i,
                            deleted_at: None,
                        })
                        .collect(),
                })
                .unwrap();
        }
    }
    drop(store);
    let start = Instant::now();
    let store = MessageStore::open(&root.0).unwrap();
    eprintln!("open {:?}", start.elapsed());
    let start = Instant::now();
    assert_eq!(
        store
            .conversation(&thread.conversation_id)
            .unwrap()
            .messages
            .len(),
        2001
    );
    eprintln!("thread {:?}", start.elapsed());
    let version = format!("{:064x}", 1);
    let start = Instant::now();
    assert_eq!(store.root_index(&version, None).unwrap().len(), 2000);
    eprintln!("index {:?}", start.elapsed());
    let start = Instant::now();
    let mut ids = std::collections::HashSet::new();
    for offset in (0..2000).step_by(100) {
        for item in store.roots_page(&version, None, offset).unwrap() {
            assert!(ids.insert(item.message_id));
        }
    }
    assert_eq!(ids.len(), 2000);
    eprintln!("2000 summaries {:?}", start.elapsed());
    let mut latency = Vec::new();
    for i in 0..20 {
        let start = Instant::now();
        let hits = store
            .reading_memory_search_scoped_page(
                "学习记录",
                ReadingMemoryFilter::All,
                ReadingMemorySort::Recent,
                None,
                i * 200,
            )
            .unwrap();
        assert_eq!(hits.len(), 200);
        latency.push(start.elapsed());
    }
    latency.sort();
    eprintln!("search p95 {:?}", latency[18]);
}

#[test]
fn reading_memory_review_resolves_live_links_and_uses_local_day_and_version() {
    use atha_backend::messages::ReadingReview;
    let root = TestRoot::new("reading-review");
    let store = MessageStore::open(&root.0).unwrap();
    let version = edition().content_version;
    let create = |book: EditionInput, text: &str| {
        let mut source = anchor();
        set_anchor_for_edition(&mut source, &book, "算术与几何");
        store
            .create_root(RootMessageDraft {
                edition: book,
                anchor: source,
                snapshot: snapshot(),
                text: Some(text.into()),
            })
            .unwrap()
    };
    let question = create(edition(), "如何证明？");
    let note = create(edition(), "推论");
    let other = create(
        EditionInput {
            content_version: "22".repeat(32),
            ..edition()
        },
        "另一版",
    );
    let reply = store
        .reply(ReplyDraft {
            conversation_id: question.conversation_id.clone(),
            reply_to_message_id: question.message_id.clone(),
            reference_ids: vec![note.message_id.clone()],
            text: "可以这样证明吗?".into(),
            rich_text: None,
        })
        .unwrap();
    let read = |review| {
        store
            .reading_review_page(
                "",
                ReadingMemoryFilter::All,
                ReadingMemorySort::Recent,
                Some(&version),
                0,
                Some(review),
            )
            .unwrap()
    };
    let links = store.message_links(&version, &reply.message_id, 0).unwrap();
    assert_eq!(links.len(), 2);
    assert!(
        links
            .iter()
            .any(|edge| edge.reply && !edge.incoming && edge.id == question.message_id)
    );
    let backlink = store.message_links(&version, &note.message_id, 0).unwrap();
    assert!(backlink[0].incoming && !backlink[0].reply && backlink[0].id == reply.message_id);
    let unanswered = read(ReadingReview::Unanswered);
    assert_eq!(unanswered.len(), 1);
    assert_eq!(unanswered[0].message_id, reply.message_id);
    let direct = ReadingReview::Message {
        edition: version.clone(),
        id: reply.message_id.clone(),
    };
    assert_eq!(read(direct.clone()), unanswered);
    assert_eq!(read(ReadingReview::Revisited), unanswered);
    let timeline = read(ReadingReview::Timeline);
    assert_eq!(timeline.len(), 3);
    assert!(
        timeline
            .windows(2)
            .all(|pair| pair[0].created_at <= pair[1].created_at)
    );
    let start = unanswered[0].created_at;
    let today = read(ReadingReview::Anniversary {
        start,
        end: start + 1,
    });
    assert!(today.contains(&unanswered[0]));
    assert!(
        !read(ReadingReview::Anniversary {
            start: start - 1,
            end: start
        })
        .contains(&unanswered[0])
    );
    let related = store
        .reading_review_page(
            "算术与几何",
            ReadingMemoryFilter::Source,
            ReadingMemorySort::Recent,
            None,
            0,
            Some(ReadingReview::Related {
                exclude: version.clone(),
            }),
        )
        .unwrap();
    assert_eq!(related.len(), 1);
    assert_eq!(related[0].message_id, other.message_id);
    store.delete(&reply.message_id, &reply.revision_id).unwrap();
    assert!(read(direct).is_empty());
    assert!(
        store
            .message_links(&version, &note.message_id, 0)
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        read(ReadingReview::Unanswered)[0].message_id,
        question.message_id
    );
    store
        .revise(&note.message_id, &note.revision_id, Some("新推论"))
        .unwrap();
    assert_eq!(
        read(ReadingReview::Revisited)[0].message_id,
        note.message_id
    );
    let latest = store
        .reply(ReplyDraft {
            conversation_id: question.conversation_id.clone(),
            reply_to_message_id: question.message_id.clone(),
            reference_ids: vec![],
            rich_text: None,
            text: "最新论证".into(),
        })
        .unwrap();
    let deleted = store.trash(&version).unwrap().pop().unwrap();
    store.restore_deleted(&version, &deleted).unwrap();
    let recent = read(ReadingReview::Revisited);
    assert!(recent.iter().any(|hit| hit.message_id == latest.message_id));
    assert!(!recent.iter().any(|hit| hit.message_id == reply.message_id));
}
