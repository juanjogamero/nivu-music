use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LibraryError {
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("invalid library request: {0}")]
    Invalid(String),
}

impl From<LibraryError> for String {
    fn from(value: LibraryError) -> Self {
        value.to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: i64,
    pub thumbnail_url: Option<String>,
    pub is_liked: bool,
    pub playlist_id: Option<String>,
    pub last_played_at: Option<i64>,
    pub local_cache_path: Option<String>,
    pub sync_status: String,
    pub needs_sync: bool,
    pub last_modified: i64,
    pub deleted_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: i64,
    pub thumbnail_url: Option<String>,
    pub is_liked: bool,
    pub playlist_id: Option<String>,
    pub last_played_at: Option<i64>,
    pub local_cache_path: Option<String>,
    pub updated_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPage<T> {
    pub items: Vec<T>,
    pub next_cursor: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntity {
    pub entity_type: String,
    pub id: String,
    pub payload: serde_json::Value,
    pub updated_at: i64,
    pub sync_status: String,
    pub needs_sync: bool,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistTrack {
    pub playlist_id: String,
    pub track_id: String,
    pub payload: serde_json::Value,
    pub position: i64,
    pub updated_at: i64,
    pub sync_status: String,
    pub needs_sync: bool,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistUpsert {
    pub playlist: serde_json::Value,
    pub tracks: Vec<serde_json::Value>,
    pub updated_at: Option<i64>,
    pub synced: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncKey {
    pub entity_type: String,
    pub id: String,
    pub updated_at: i64,
    pub sync_status: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackSyncKey {
    pub id: String,
    pub last_modified: i64,
    pub sync_status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncProgress {
    pub total: usize,
    pub processed: usize,
    pub status: String,
    pub message: Option<String>,
}

pub struct LibraryState {
    conn: Mutex<Connection>,
}

impl LibraryState {
    pub fn open(app: &AppHandle) -> Result<Self, LibraryError> {
        let mut dir = app
            .path()
            .app_data_dir()
            .map_err(|error| LibraryError::Invalid(format!("cannot resolve app data dir: {error}")))?;
        dir.push("library");
        std::fs::create_dir_all(&dir).map_err(|error| {
            LibraryError::Invalid(format!("cannot create library directory: {error}"))
        })?;
        let path: PathBuf = dir.join("armory.sqlite3");
        let conn = Connection::open(path)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA foreign_keys=ON;
             PRAGMA synchronous=NORMAL;",
        )?;
        migrate(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }
}

fn migrate(conn: &Connection) -> Result<(), LibraryError> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS library_items (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL DEFAULT '',
            album TEXT,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            thumbnail_url TEXT,
            is_liked INTEGER NOT NULL DEFAULT 0 CHECK(is_liked IN (0,1)),
            playlist_id TEXT,
            last_played_at INTEGER,
            local_cache_path TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            purged_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            needs_sync INTEGER NOT NULL DEFAULT 1,
            last_modified INTEGER NOT NULL
        );
        "#,
    )?;
    let mut pragma = conn.prepare("PRAGMA table_info(library_items)")?;
    let existing_columns: std::collections::HashSet<String> = pragma
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<_, _>>()?;
    drop(pragma);
    for (column, definition) in [
        ("needs_sync", "INTEGER NOT NULL DEFAULT 1"),
        ("last_modified", "INTEGER"),
        ("purged_at", "INTEGER"),
    ] {
        if !existing_columns.contains(column) {
            let sql = format!("ALTER TABLE library_items ADD COLUMN {column} {definition}");
            conn.execute_batch(&sql)?;
        }
    }
    conn.execute_batch(
        "UPDATE library_items
         SET needs_sync=1
         WHERE needs_sync IS NULL;
         UPDATE library_items
         SET last_modified=COALESCE(last_modified, updated_at)
         WHERE last_modified IS NULL;",
    )?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS library_items (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL DEFAULT '',
            album TEXT,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            thumbnail_url TEXT,
            is_liked INTEGER NOT NULL DEFAULT 0 CHECK(is_liked IN (0,1)),
            playlist_id TEXT,
            last_played_at INTEGER,
            local_cache_path TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            purged_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            needs_sync INTEGER NOT NULL DEFAULT 1,
            last_modified INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_library_items_updated ON library_items(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_library_items_sync ON library_items(sync_status, updated_at);
        CREATE INDEX IF NOT EXISTS idx_library_items_liked ON library_items(is_liked, updated_at DESC);

        CREATE TABLE IF NOT EXISTS playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            browse_id TEXT,
            is_editable INTEGER NOT NULL DEFAULT 1 CHECK(is_editable IN (0,1)),
            thumbnail_url TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending'
                CHECK(sync_status IN ('pending','synced','conflict')),
            deleted_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playlist_tracks (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending'
                CHECK(sync_status IN ('pending','synced','conflict')),
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (playlist_id, track_id),
            FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
            FOREIGN KEY (track_id) REFERENCES library_items(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_playlist_tracks_position
            ON playlist_tracks(playlist_id, position);

        CREATE TABLE IF NOT EXISTS playback_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            track_id TEXT NOT NULL,
            played_at INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending'
                CHECK(sync_status IN ('pending','synced','conflict')),
            FOREIGN KEY (track_id) REFERENCES library_items(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_playback_history_played
            ON playback_history(played_at DESC);

        CREATE TABLE IF NOT EXISTS sync_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            next_retry_at INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            UNIQUE(entity_type, entity_id)
        );
        CREATE INDEX IF NOT EXISTS idx_sync_queue_ready
            ON sync_queue(next_retry_at, updated_at);

        CREATE TABLE IF NOT EXISTS library_sync_metadata (
            user_id TEXT PRIMARY KEY,
            last_sync_date INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS library_sync_locks (
            user_id TEXT PRIMARY KEY,
            token TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS library_entities (
            entity_type TEXT NOT NULL CHECK(entity_type IN ('album','artist','playlist')),
            id TEXT NOT NULL,
            payload TEXT NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(entity_type, id)
        );
        CREATE INDEX IF NOT EXISTS idx_library_entities_pending
            ON library_entities(needs_sync, updated_at);

        CREATE TABLE IF NOT EXISTS library_playlist_items (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            payload TEXT NOT NULL,
            position INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(playlist_id, track_id)
        );
        CREATE INDEX IF NOT EXISTS idx_playlist_items_pending
            ON library_playlist_items(needs_sync, updated_at);
        "#,
    )?;
    migrate_sync_statuses(conn)?;
    Ok(())
}

fn migrate_sync_statuses(conn: &Connection) -> Result<(), LibraryError> {
    let has_delta_status = |table: &str| -> Result<bool, LibraryError> {
        let sql: Option<String> = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name=?1",
                params![table],
                |row| row.get(0),
            )
            .optional()?;
        Ok(sql
            .map(|definition| {
                definition.contains("pending_create")
                    && definition.contains("pending_update")
                    && definition.contains("pending_delete")
            })
            .unwrap_or(false))
    };

    let library_definition: Option<String> = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='library_items'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let has_legacy_column = {
        let mut stmt = conn.prepare("PRAGMA table_info(library_items)")?;
        let columns = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<std::collections::HashSet<_>, _>>()?;
        columns.contains("legacy_exists")
    };
    let current_track_schema = library_definition
        .as_deref()
        .map(|sql| sql.contains("purged_at") && !sql.contains("legacy_exists"))
        .unwrap_or(false);

    if current_track_schema
        && has_delta_status("library_items")?
        && has_delta_status("library_entities")?
        && has_delta_status("library_playlist_items")?
    {
        return Ok(());
    }

    if !has_legacy_column {
        conn.execute_batch(
            "ALTER TABLE library_items
             ADD COLUMN legacy_exists INTEGER NOT NULL DEFAULT 0 CHECK(legacy_exists IN (0,1));",
        )?;
    }

    conn.execute_batch(
        r#"
        PRAGMA foreign_keys=OFF;
        BEGIN IMMEDIATE;

        CREATE TABLE library_items_new (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL DEFAULT '',
            album TEXT,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            thumbnail_url TEXT,
            is_liked INTEGER NOT NULL DEFAULT 0 CHECK(is_liked IN (0,1)),
            playlist_id TEXT,
            last_played_at INTEGER,
            local_cache_path TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            purged_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            needs_sync INTEGER NOT NULL DEFAULT 1,
            last_modified INTEGER NOT NULL
        );
        INSERT INTO library_items_new(
            id,title,artist,album,duration_ms,thumbnail_url,is_liked,playlist_id,
            last_played_at,local_cache_path,sync_status,remote_exists,deleted_at,purged_at,
            created_at,updated_at,needs_sync,last_modified
        )
        SELECT id,title,artist,album,duration_ms,thumbnail_url,is_liked,playlist_id,
            last_played_at,local_cache_path,
            CASE
                WHEN deleted_at IS NOT NULL AND needs_sync=1 THEN 'pending_delete'
                WHEN legacy_exists=1 AND is_liked=1 THEN 'pending_create'
                WHEN needs_sync=0 THEN 'synced'
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 'pending_create'
                ELSE 'pending_update'
            END,
            CASE
                WHEN legacy_exists=1 AND is_liked=1 THEN 0
                WHEN deleted_at IS NOT NULL OR needs_sync=0 THEN 1
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 0
                ELSE 1
            END,
            deleted_at,
            CASE WHEN legacy_exists=1 AND is_liked=1 THEN NULL ELSE purged_at END,
            created_at,updated_at,
            CASE WHEN legacy_exists=1 AND is_liked=1 THEN 1 ELSE needs_sync END,
            COALESCE(last_modified,updated_at)
        FROM library_items;
        DROP TABLE library_items;
        ALTER TABLE library_items_new RENAME TO library_items;

        CREATE TABLE library_entities_new (
            entity_type TEXT NOT NULL CHECK(entity_type IN ('album','artist','playlist')),
            id TEXT NOT NULL,
            payload TEXT NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(entity_type,id)
        );
        INSERT INTO library_entities_new(
            entity_type,id,payload,sync_status,needs_sync,remote_exists,deleted_at,
            created_at,updated_at,last_modified
        )
        SELECT entity_type,id,payload,
            CASE
                WHEN deleted_at IS NOT NULL AND needs_sync=1 THEN 'pending_delete'
                WHEN needs_sync=0 THEN 'synced'
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 'pending_create'
                ELSE 'pending_update'
            END,
            needs_sync,
            CASE
                WHEN deleted_at IS NOT NULL OR needs_sync=0 THEN 1
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 0
                ELSE 1
            END,
            deleted_at,created_at,updated_at,COALESCE(last_modified,updated_at)
        FROM library_entities;
        DROP TABLE library_entities;
        ALTER TABLE library_entities_new RENAME TO library_entities;

        CREATE TABLE library_playlist_items_new (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            payload TEXT NOT NULL,
            position INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(playlist_id,track_id)
        );
        INSERT INTO library_playlist_items_new(
            playlist_id,track_id,payload,position,sync_status,needs_sync,remote_exists,
            deleted_at,updated_at,last_modified
        )
        SELECT playlist_id,track_id,payload,position,
            CASE
                WHEN deleted_at IS NOT NULL AND needs_sync=1 THEN 'pending_delete'
                WHEN needs_sync=0 THEN 'synced'
                WHEN COALESCE(last_modified,updated_at)<=updated_at THEN 'pending_create'
                ELSE 'pending_update'
            END,
            needs_sync,
            CASE
                WHEN deleted_at IS NOT NULL OR needs_sync=0 THEN 1
                WHEN COALESCE(last_modified,updated_at)<=updated_at THEN 0
                ELSE 1
            END,
            deleted_at,updated_at,COALESCE(last_modified,updated_at)
        FROM library_playlist_items;
        DROP TABLE library_playlist_items;
        ALTER TABLE library_playlist_items_new RENAME TO library_playlist_items;

        CREATE INDEX idx_library_items_updated ON library_items(updated_at DESC);
        CREATE INDEX idx_library_items_sync ON library_items(sync_status, updated_at);
        CREATE INDEX idx_library_items_liked ON library_items(is_liked, updated_at DESC);
        CREATE INDEX idx_library_entities_pending ON library_entities(sync_status, updated_at);
        CREATE INDEX idx_playlist_items_pending ON library_playlist_items(sync_status, updated_at);

        COMMIT;
        PRAGMA foreign_keys=ON;
        "#,
    )?;
    Ok(())
}

fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn validate_track(track: &UpsertTrack) -> Result<(), LibraryError> {
    if track.id.is_empty() || track.id.len() > 64 {
        return Err(LibraryError::Invalid("track id must be 1-64 characters".into()));
    }
    if track.title.len() > 500 {
        return Err(LibraryError::Invalid("track title is too long".into()));
    }
    Ok(())
}

#[tauri::command]
pub fn library_upsert_track(
    state: State<'_, LibraryState>,
    track: UpsertTrack,
) -> Result<LibraryTrack, String> {
    validate_track(&track).map_err(String::from)?;
    let now = now_millis();
    let updated = track.updated_at.unwrap_or(now);
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    tx.execute(
        r#"
        INSERT INTO library_items (
            id, title, artist, album, duration_ms, thumbnail_url, is_liked,
            playlist_id, last_played_at, local_cache_path,
            sync_status, remote_exists, deleted_at, created_at, updated_at,
            needs_sync,last_modified
        ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'pending_create',0,NULL,?11,?12,1,?12)
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title,
            artist=excluded.artist,
            album=excluded.album,
            duration_ms=excluded.duration_ms,
            thumbnail_url=excluded.thumbnail_url,
            is_liked=excluded.is_liked,
            playlist_id=excluded.playlist_id,
            last_played_at=CASE
                WHEN excluded.last_played_at IS NOT NULL THEN excluded.last_played_at
                ELSE library_items.last_played_at
            END,
            local_cache_path=CASE
                WHEN excluded.local_cache_path IS NOT NULL THEN excluded.local_cache_path
                ELSE library_items.local_cache_path
            END,
            purged_at=NULL,
            sync_status=CASE WHEN library_items.remote_exists=1
                THEN 'pending_update' ELSE 'pending_create' END,
            deleted_at=NULL,
            updated_at=excluded.updated_at,
            needs_sync=1,
            last_modified=excluded.updated_at
        "#,
        params![
            track.id,
            track.title,
            track.artist,
            track.album,
            track.duration_ms,
            track.thumbnail_url,
            track.is_liked as i64,
            track.playlist_id,
            track.last_played_at,
            track.local_cache_path,
            now,
            updated
        ],
    )
    .map_err(|error| error.to_string())?;
    tx.commit().map_err(|error| error.to_string())?;
    library_track(&conn, &track.id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_upsert_track_synced(
    state: State<'_, LibraryState>,
    track: UpsertTrack,
) -> Result<LibraryTrack, String> {
    validate_track(&track).map_err(String::from)?;
    let now = now_millis();
    let updated = track.updated_at.unwrap_or(now);
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    tx.execute(
        r#"
        INSERT INTO library_items (
            id,title,artist,album,duration_ms,thumbnail_url,is_liked,
            playlist_id,last_played_at,local_cache_path,sync_status,
            remote_exists,deleted_at,created_at,updated_at,needs_sync,last_modified
        ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'synced',1,NULL,?11,?12,0,?12)
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title, artist=excluded.artist, album=excluded.album,
            duration_ms=excluded.duration_ms, thumbnail_url=excluded.thumbnail_url,
            is_liked=excluded.is_liked, playlist_id=excluded.playlist_id,
            last_played_at=excluded.last_played_at,
            local_cache_path=excluded.local_cache_path,
            sync_status='synced', deleted_at=NULL, updated_at=excluded.updated_at,
            needs_sync=0, last_modified=excluded.last_modified,
            remote_exists=1,
            purged_at=NULL
        WHERE library_items.sync_status='synced'
        "#,
        params![
            track.id, track.title, track.artist, track.album, track.duration_ms,
            track.thumbnail_url, track.is_liked as i64, track.playlist_id,
            track.last_played_at, track.local_cache_path, now, updated
        ],
    )
    .map_err(|error| error.to_string())?;
    tx.commit().map_err(|error| error.to_string())?;
    library_track(&conn, &track.id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_set_liked(
    state: State<'_, LibraryState>,
    id: String,
    is_liked: bool,
) -> Result<(), String> {
    let now = now_millis();
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let changed = conn.execute(
        "UPDATE library_items
         SET is_liked=?1,
             sync_status=CASE
                WHEN ?1=1 AND remote_exists=1 THEN 'pending_update'
                WHEN ?1=1 THEN 'pending_create'
                WHEN remote_exists=1 THEN 'pending_delete'
                ELSE 'synced'
             END,
             deleted_at=CASE WHEN ?1=1 THEN NULL ELSE ?2 END,
             purged_at=CASE WHEN ?1=1 THEN NULL ELSE purged_at END,
             updated_at=?2,
             needs_sync=CASE WHEN ?1=1 OR remote_exists=1
                THEN 1 ELSE 0 END,
             last_modified=?2
         WHERE id=?3",
        params![is_liked as i64, now, id],
    )
    .map_err(|error| error.to_string())?;
    if changed == 0 {
        return Err(format!("track not found: {id}"));
    }
    enqueue(&conn, "track", &id, "upsert", now)?;
    Ok(())
}

#[tauri::command]
pub fn library_toggle_liked(
    state: State<'_, LibraryState>,
    track: UpsertTrack,
) -> Result<LibraryTrack, String> {
    validate_track(&track).map_err(String::from)?;
    let now = now_millis();
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;

    let next_liked = track.is_liked;

    conn.execute(
        r#"
        INSERT INTO library_items (
            id,title,artist,album,duration_ms,thumbnail_url,is_liked,
            playlist_id,last_played_at,local_cache_path,sync_status,remote_exists,
            deleted_at,purged_at,created_at,updated_at,needs_sync,last_modified
        ) VALUES (
            ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,
            CASE WHEN ?7=1 THEN 'pending_create' ELSE 'synced' END,
            0,CASE WHEN ?7=1 THEN NULL ELSE ?12 END,NULL,?11,?12,
            CASE WHEN ?7=1 THEN 1 ELSE 0 END,?12
        )
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title,
            artist=excluded.artist,
            album=excluded.album,
            duration_ms=excluded.duration_ms,
            thumbnail_url=excluded.thumbnail_url,
            is_liked=?7,
            playlist_id=excluded.playlist_id,
            local_cache_path=CASE
                WHEN excluded.local_cache_path IS NOT NULL
                THEN excluded.local_cache_path
                ELSE library_items.local_cache_path
            END,
            sync_status=CASE
                WHEN ?7=1 AND library_items.remote_exists=0
                    AND library_items.sync_status='pending_create' THEN 'pending_create'
                WHEN ?7=1 AND library_items.remote_exists=1 THEN 'pending_update'
                WHEN ?7=1 THEN 'pending_create'
                WHEN library_items.remote_exists=1 THEN 'pending_delete'
                ELSE 'synced'
            END,
            remote_exists=library_items.remote_exists,
            deleted_at=CASE WHEN ?7=1 THEN NULL ELSE ?12 END,
            purged_at=CASE WHEN ?7=1 THEN NULL ELSE library_items.purged_at END,
            updated_at=?12,
            needs_sync=CASE
                WHEN ?7=1 OR library_items.remote_exists=1 THEN 1
                ELSE 0
            END,
            last_modified=?12
        "#,
        params![
            track.id,
            track.title,
            track.artist,
            track.album,
            track.duration_ms,
            track.thumbnail_url,
            next_liked as i64,
            track.playlist_id,
            track.last_played_at,
            track.local_cache_path,
            now,
            now
        ],
    )
    .map_err(|error| error.to_string())?;

    enqueue(&conn, "track", &track.id, "upsert", now)?;
    library_track(&conn, &track.id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_delete_track(
    state: State<'_, LibraryState>,
    id: String,
) -> Result<(), String> {
    let now = now_millis();
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let changed = conn.execute(
        "UPDATE library_items
         SET deleted_at=?1,
             sync_status=CASE WHEN remote_exists=1 THEN 'pending_delete' ELSE 'synced' END,
             updated_at=?1,
             needs_sync=remote_exists,
             last_modified=?1
         WHERE id=?2",
        params![now, id],
    )
    .map_err(|error| error.to_string())?;
    if changed == 0 {
        return Err(format!("track not found: {id}"));
    }
    enqueue(&conn, "track", &id, "delete", now)?;
    Ok(())
}

#[tauri::command]
pub fn library_queue_track_delete(
    state: State<'_, LibraryState>,
    id: String,
    updated_at: i64,
) -> Result<(), String> {
    if id.is_empty() || updated_at <= 0 {
        return Err("valid track id and deletion timestamp are required".into());
    }
    let conn = state
        .conn
        .lock()
        .map_err(|_| "library database is busy")?;
    let changed = conn.execute(
        r#"
        INSERT INTO library_items(
            id,title,artist,duration_ms,is_liked,sync_status,remote_exists,deleted_at,
            purged_at,created_at,updated_at,needs_sync,last_modified
        ) VALUES(?1,'','',0,0,'pending_delete',1,?2,NULL,?2,?2,1,?2)
        ON CONFLICT(id) DO UPDATE SET
            deleted_at=excluded.deleted_at,
            sync_status='pending_delete',
            updated_at=excluded.updated_at,
            needs_sync=1,
            last_modified=excluded.last_modified,
            remote_exists=1,
            is_liked=0
        WHERE library_items.sync_status='synced'
        "#,
        params![id, updated_at],
    )
    .map_err(|error| error.to_string())?;
    if changed > 0 {
        enqueue(&conn, "track", &id, "delete", updated_at)?;
    }
    Ok(())
}

#[tauri::command]
pub fn library_record_playback(
    state: State<'_, LibraryState>,
    track: UpsertTrack,
) -> Result<(), String> {
    validate_track(&track).map_err(String::from)?;
    let now = now_millis();
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    tx.execute(
        r#"
        INSERT INTO library_items(
            id,title,artist,album,duration_ms,thumbnail_url,is_liked,
            playlist_id,last_played_at,local_cache_path,sync_status,
            remote_exists,deleted_at,created_at,updated_at,needs_sync,last_modified
        ) VALUES(?1,?2,?3,?4,?5,?6,0,?7,?8,?9,'synced',0,NULL,?8,?8,0,?8)
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title,
            artist=excluded.artist,
            album=excluded.album,
            duration_ms=excluded.duration_ms,
            thumbnail_url=excluded.thumbnail_url,
            playlist_id=excluded.playlist_id,
            last_played_at=excluded.last_played_at,
            local_cache_path=COALESCE(excluded.local_cache_path,library_items.local_cache_path),
            sync_status=CASE
                WHEN library_items.sync_status='pending_create'
                    AND library_items.is_liked=1 THEN 'pending_create'
                WHEN library_items.remote_exists=1 AND library_items.is_liked=1
                    THEN 'pending_update'
                ELSE library_items.sync_status
            END,
            deleted_at=library_items.deleted_at,
            updated_at=excluded.updated_at,
            needs_sync=CASE
                WHEN library_items.sync_status='pending_create' THEN 1
                WHEN library_items.remote_exists=1 AND library_items.is_liked=1 THEN 1
                ELSE library_items.needs_sync
            END,
            last_modified=excluded.last_modified
        "#,
        params![
            track.id,
            track.title,
            track.artist,
            track.album,
            track.duration_ms,
            track.thumbnail_url,
            track.playlist_id,
            now,
            track.local_cache_path
        ],
    )
    .map_err(|error| error.to_string())?;
    tx.execute(
        "INSERT INTO playback_history(track_id, played_at, sync_status)
         VALUES(?1,?2,'pending')",
        params![track.id, now],
    )
    .map_err(|error| error.to_string())?;
    enqueue(&tx, "track", &track.id, "upsert", now)?;
    tx.commit().map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn library_list(
    state: State<'_, LibraryState>,
    limit: i64,
    cursor: Option<i64>,
    liked_only: bool,
) -> Result<LibraryPage<LibraryTrack>, String> {
    if !(1..=100000).contains(&limit) {
        return Err("limit must be between 1 and 100000".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let mut sql = String::from(
        "SELECT id,title,artist,album,duration_ms,thumbnail_url,is_liked,
                playlist_id,last_played_at,local_cache_path,sync_status,
                deleted_at,created_at,updated_at,needs_sync,last_modified
         FROM library_items
         WHERE deleted_at IS NULL",
    );
    if liked_only {
        sql.push_str(" AND is_liked=1");
    }
    if cursor.is_some() {
        sql.push_str(" AND updated_at < ?3");
    }
    sql.push_str(" ORDER BY updated_at DESC LIMIT ?1");

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    let row_mapper = |row: &rusqlite::Row| -> rusqlite::Result<LibraryTrack> {
        Ok(LibraryTrack {
            id: row.get(0)?,
            title: row.get(1)?,
            artist: row.get(2)?,
            album: row.get(3)?,
            duration_ms: row.get(4)?,
            thumbnail_url: row.get(5)?,
            is_liked: row.get::<_, i64>(6)? != 0,
            playlist_id: row.get(7)?,
            last_played_at: row.get(8)?,
            local_cache_path: row.get(9)?,
            sync_status: row.get(10)?,
            deleted_at: row.get(11)?,
            created_at: row.get(12)?,
            updated_at: row.get(13)?,
            needs_sync: row.get::<_, i64>(14)? != 0,
            last_modified: row.get(15)?,
        })
    };
    let items: Vec<LibraryTrack> = if let Some(cursor) = cursor {
        stmt.query_map(params![limit, liked_only, cursor], row_mapper)
            .map_err(|error| error.to_string())?
            .collect::<Result<_, _>>()
            .map_err(|error| error.to_string())?
    } else {
        stmt.query_map(params![limit, liked_only, 0], row_mapper)
            .map_err(|error| error.to_string())?
            .collect::<Result<_, _>>()
            .map_err(|error| error.to_string())?
    };
    let next_cursor = items.last().map(|item| item.updated_at);
    Ok(LibraryPage { items, next_cursor })
}

#[tauri::command]
pub fn library_pending_tracks(
    state: State<'_, LibraryState>,
    limit: i64,
) -> Result<Vec<LibraryTrack>, String> {
    if !(1..=100000).contains(&limit) {
        return Err("limit must be between 1 and 100000".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let mut stmt = conn.prepare(
        "SELECT id,title,artist,album,duration_ms,thumbnail_url,is_liked,
                playlist_id,last_played_at,local_cache_path,sync_status,
                deleted_at,created_at,updated_at,needs_sync,last_modified
         FROM library_items
         WHERE sync_status!='synced'
           AND (is_liked=1 OR deleted_at IS NOT NULL)
         ORDER BY updated_at ASC
         LIMIT ?1",
    )
    .map_err(|error| error.to_string())?;
    let items = stmt
        .query_map(params![limit], |row| {
            Ok(LibraryTrack {
                id: row.get(0)?, title: row.get(1)?, artist: row.get(2)?,
                album: row.get(3)?, duration_ms: row.get(4)?,
                thumbnail_url: row.get(5)?, is_liked: row.get::<_, i64>(6)? != 0,
                playlist_id: row.get(7)?, last_played_at: row.get(8)?,
                local_cache_path: row.get(9)?, sync_status: row.get(10)?,
                deleted_at: row.get(11)?, created_at: row.get(12)?,
                updated_at: row.get(13)?,
                needs_sync: row.get::<_, i64>(14)? != 0,
                last_modified: row.get(15)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(items)
}

#[tauri::command]
pub fn library_mark_synced(
    state: State<'_, LibraryState>,
    tracks: Vec<TrackSyncKey>,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for track in tracks {
        mark_track_sync_result(&tx, &track)?;
    }
    tx.commit().map_err(|error| error.to_string())?;
    Ok(())
}

fn mark_track_sync_result(conn: &Connection, track: &TrackSyncKey) -> Result<(), String> {
    match track.sync_status.as_str() {
        "pending_create" | "pending_update" | "pending_delete" => {}
        status => return Err(format!("invalid pending sync status: {status}")),
    }
    let changed = if track.sync_status == "pending_delete" {
        conn.execute(
            "UPDATE library_items
             SET sync_status='synced',needs_sync=0,remote_exists=0,
                 is_liked=0,deleted_at=NULL,purged_at=?3
             WHERE id=?1 AND last_modified=?2 AND sync_status=?4",
            params![track.id, track.last_modified, now_millis(), track.sync_status],
        )
    } else {
        conn.execute(
            "UPDATE library_items
             SET sync_status='synced',needs_sync=0,remote_exists=1,purged_at=NULL
             WHERE id=?1 AND last_modified=?2 AND sync_status=?3",
            params![track.id, track.last_modified, track.sync_status],
        )
    }
    .map_err(|error| error.to_string())?;
    if changed > 0 {
        conn.execute(
            "DELETE FROM sync_queue
             WHERE entity_type='track' AND entity_id=?1",
            params![track.id],
        )
        .map_err(|error| error.to_string())?;
    } else if track.sync_status == "pending_delete" {
        conn.execute(
            "UPDATE library_items
             SET remote_exists=0,
                 sync_status=CASE WHEN is_liked=1
                    THEN 'pending_create' ELSE 'synced' END,
                 needs_sync=CASE WHEN is_liked=1 THEN 1 ELSE 0 END,
                 deleted_at=NULL,
                 purged_at=CASE WHEN is_liked=1 THEN NULL ELSE ?3 END
             WHERE id=?1 AND last_modified!=?2",
            params![track.id, track.last_modified, now_millis()],
        )
        .map_err(|error| error.to_string())?;
    } else {
        conn.execute(
            "UPDATE library_items
             SET remote_exists=1,
                 sync_status=CASE WHEN deleted_at IS NOT NULL
                    THEN 'pending_delete' ELSE 'pending_update' END,
                 needs_sync=1
             WHERE id=?1 AND last_modified!=?2",
            params![track.id, track.last_modified],
        )
        .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn library_mark_conflict(
    state: State<'_, LibraryState>,
    ids: Vec<String>,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for id in ids {
        tx.execute(
            "UPDATE library_items
             SET sync_status='pending_update',needs_sync=1
             WHERE id=?1 AND sync_status!='synced'",
            params![id],
        )
        .map_err(|error| error.to_string())?;
    }
    tx.commit().map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn library_report_sync_progress(
    app: AppHandle,
    total: usize,
    processed: usize,
    status: String,
    message: Option<String>,
) -> Result<(), String> {
    app.emit(
        "sync_progress",
        SyncProgress {
            total,
            processed,
            status,
            message,
        },
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_upsert_entity(
    state: State<'_, LibraryState>,
    entity_type: String,
    id: String,
    payload: serde_json::Value,
    updated_at: Option<i64>,
    synced: Option<bool>,
) -> Result<(), String> {
    validate_entity(&entity_type, &id)?;
    let now = now_millis();
    let updated = updated_at.unwrap_or(now);
    let is_synced = synced.unwrap_or(false);
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let payload = serde_json::to_string(&payload).map_err(|error| error.to_string())?;
    if is_synced {
        conn.execute(
            r#"
            INSERT INTO library_entities(
                entity_type,id,payload,sync_status,needs_sync,remote_exists,deleted_at,
                created_at,updated_at,last_modified
            ) VALUES(?1,?2,?3,'synced',0,1,NULL,?4,?5,?5)
            ON CONFLICT(entity_type,id) DO UPDATE SET
                payload=excluded.payload,
                sync_status='synced',
                needs_sync=0,
                remote_exists=1,
                deleted_at=NULL,
                updated_at=excluded.updated_at,
                last_modified=excluded.last_modified
            WHERE library_entities.sync_status='synced'
            "#,
            params![entity_type, id, payload, now, updated],
        )
        .map_err(|error| error.to_string())?;
    } else {
        conn.execute(
            r#"
            INSERT INTO library_entities(
                entity_type,id,payload,sync_status,needs_sync,remote_exists,deleted_at,
                created_at,updated_at,last_modified
            ) VALUES(?1,?2,?3,'pending_create',1,0,NULL,?4,?5,?5)
            ON CONFLICT(entity_type,id) DO UPDATE SET
                payload=excluded.payload,
                sync_status=CASE WHEN library_entities.remote_exists=1
                    THEN 'pending_update' ELSE 'pending_create' END,
                needs_sync=1,
                deleted_at=NULL,
                updated_at=excluded.updated_at,
                last_modified=excluded.last_modified
            "#,
            params![entity_type, id, payload, now, updated],
        )
        .map_err(|error| error.to_string())?;
        enqueue(&conn, &entity_type, &id, "upsert", updated)?;
    }
    Ok(())
}

#[tauri::command]
pub fn library_upsert_playlist(
    state: State<'_, LibraryState>,
    playlist: PlaylistUpsert,
) -> Result<(), String> {
    let id = playlist
        .playlist
        .get("id")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "playlist id is required".to_string())?
        .to_string();
    validate_entity("playlist", &id)?;
    let now = now_millis();
    let updated = playlist.updated_at.unwrap_or(now);
    let synced = playlist.synced.unwrap_or(false);
    let mut metadata = playlist.playlist;
    if let Some(object) = metadata.as_object_mut() {
        object.remove("songs");
    }
    let metadata_json = serde_json::to_string(&metadata).map_err(|error| error.to_string())?;
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    let sync_status = if synced { "synced" } else { "pending_create" };
    let needs_sync = !synced;
    tx.execute(
        r#"
        INSERT INTO library_entities(
            entity_type,id,payload,sync_status,needs_sync,remote_exists,deleted_at,
            created_at,updated_at,last_modified
        ) VALUES('playlist',?1,?2,?3,?4,?7,NULL,?5,?6,?6)
        ON CONFLICT(entity_type,id) DO UPDATE SET
            payload=excluded.payload,
            sync_status=CASE WHEN ?7=1 THEN 'synced'
                WHEN library_entities.remote_exists=1 THEN 'pending_update'
                ELSE 'pending_create' END,
            needs_sync=CASE WHEN ?7=1 THEN 0 ELSE 1 END,
            remote_exists=CASE WHEN ?7=1 THEN 1 ELSE library_entities.remote_exists END,
            deleted_at=NULL,
            updated_at=excluded.updated_at,
            last_modified=excluded.last_modified
        WHERE ?7=0 OR library_entities.sync_status='synced'
        "#,
        params![
            id,
            metadata_json,
            sync_status,
            needs_sync as i64,
            now,
            updated,
            synced as i64
        ],
    )
    .map_err(|error| error.to_string())?;

    let mut track_ids = Vec::with_capacity(playlist.tracks.len());
    for (index, track) in playlist.tracks.iter().enumerate() {
        let track_id = track
            .get("id")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| format!("playlist track at index {index} has no id"))?
            .to_string();
        if track_id.is_empty() || track_id.len() > 64 {
            return Err(format!("invalid playlist track id: {track_id}"));
        }
        let position = track
            .get("position")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(index as i64);
        let track_json = serde_json::to_string(track).map_err(|error| error.to_string())?;
        tx.execute(
            r#"
            INSERT INTO library_playlist_items(
                playlist_id,track_id,payload,position,sync_status,needs_sync,remote_exists,
                deleted_at,updated_at,last_modified
            ) VALUES(?1,?2,?3,?4,?5,?6,?8,NULL,?7,?7)
            ON CONFLICT(playlist_id,track_id) DO UPDATE SET
                payload=excluded.payload,
                position=excluded.position,
                sync_status=CASE WHEN ?8=1 THEN 'synced'
                    WHEN library_playlist_items.remote_exists=1 THEN 'pending_update'
                    ELSE 'pending_create' END,
                needs_sync=CASE WHEN ?8=1 THEN 0 ELSE 1 END,
                remote_exists=CASE WHEN ?8=1 THEN 1 ELSE library_playlist_items.remote_exists END,
                deleted_at=NULL,
                updated_at=excluded.updated_at,
                last_modified=excluded.last_modified
            WHERE ?8=0 OR library_playlist_items.sync_status='synced'
            "#,
            params![
                id,
                track_id,
                track_json,
                position,
                sync_status,
                needs_sync as i64,
                updated,
                synced as i64
            ],
        )
        .map_err(|error| error.to_string())?;
        track_ids.push(track_id);
    }

    if !synced {
        let now = now_millis();
        let mut stmt = tx
            .prepare("SELECT track_id FROM library_playlist_items WHERE playlist_id=?1 AND deleted_at IS NULL")
            .map_err(|error| error.to_string())?;
        let existing: Vec<String> = stmt
            .query_map(params![id], |row| row.get(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<_, _>>()
            .map_err(|error| error.to_string())?;
        drop(stmt);
        for existing_id in existing {
            if !track_ids.contains(&existing_id) {
                tx.execute(
                    "UPDATE library_playlist_items
                     SET deleted_at=?1,updated_at=?1,last_modified=?1,
                         needs_sync=remote_exists,
                         sync_status=CASE WHEN remote_exists=1
                            THEN 'pending_delete' ELSE 'synced' END
                     WHERE playlist_id=?2 AND track_id=?3",
                    params![now, id, existing_id],
                )
                .map_err(|error| error.to_string())?;
            }
        }
        enqueue(&tx, "playlist", &id, "upsert", updated)?;
    }

    tx.commit().map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn library_list_entities(
    state: State<'_, LibraryState>,
    entity_type: Option<String>,
) -> Result<Vec<LibraryEntity>, String> {
    if let Some(kind) = entity_type.as_deref() {
        if !matches!(kind, "album" | "artist" | "playlist") {
            return Err(format!("unsupported library entity type: {kind}"));
        }
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let sql = if entity_type.is_some() {
        "SELECT entity_type,id,payload,updated_at,sync_status,needs_sync,deleted_at
         FROM library_entities WHERE deleted_at IS NULL AND entity_type=?1
         ORDER BY updated_at DESC"
    } else {
        "SELECT entity_type,id,payload,updated_at,sync_status,needs_sync,deleted_at
         FROM library_entities WHERE deleted_at IS NULL
         ORDER BY updated_at DESC"
    };
    let mut stmt = conn.prepare(sql).map_err(|error| error.to_string())?;
    let map_row = |row: &rusqlite::Row| -> rusqlite::Result<LibraryEntity> {
        let payload: String = row.get(2)?;
        let payload = serde_json::from_str(&payload).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                2,
                rusqlite::types::Type::Text,
                Box::new(error),
            )
        })?;
        Ok(LibraryEntity {
            entity_type: row.get(0)?,
            id: row.get(1)?,
            payload,
            updated_at: row.get(3)?,
            sync_status: row.get(4)?,
            needs_sync: row.get::<_, i64>(5)? != 0,
            deleted_at: row.get(6)?,
        })
    };
    let entities = if let Some(kind) = entity_type {
        stmt.query_map(params![kind], map_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    } else {
        stmt.query_map([], map_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };
    Ok(entities)
}

#[tauri::command]
pub fn library_list_playlist_tracks(
    state: State<'_, LibraryState>,
    playlist_id: Option<String>,
) -> Result<Vec<PlaylistTrack>, String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let (sql, params_playlist) = if playlist_id.is_some() {
        (
            "SELECT playlist_id,track_id,payload,position,updated_at,sync_status,needs_sync,deleted_at
             FROM library_playlist_items WHERE deleted_at IS NULL AND playlist_id=?1
             ORDER BY playlist_id,position",
            playlist_id,
        )
    } else {
        (
            "SELECT playlist_id,track_id,payload,position,updated_at,sync_status,needs_sync,deleted_at
             FROM library_playlist_items WHERE deleted_at IS NULL
             ORDER BY playlist_id,position",
            None,
        )
    };
    let mut stmt = conn.prepare(sql).map_err(|error| error.to_string())?;
    let map_row = |row: &rusqlite::Row| -> rusqlite::Result<PlaylistTrack> {
        let json: String = row.get(2)?;
        let payload = serde_json::from_str(&json).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                2,
                rusqlite::types::Type::Text,
                Box::new(error),
            )
        })?;
        Ok(PlaylistTrack {
            playlist_id: row.get(0)?,
            track_id: row.get(1)?,
            payload,
            position: row.get(3)?,
            updated_at: row.get(4)?,
            sync_status: row.get(5)?,
            needs_sync: row.get::<_, i64>(6)? != 0,
            deleted_at: row.get(7)?,
        })
    };
    let tracks = if let Some(id) = params_playlist {
        stmt.query_map(params![id], map_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    } else {
        stmt.query_map([], map_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };
    Ok(tracks)
}

#[tauri::command]
pub fn library_pending_entities(
    state: State<'_, LibraryState>,
    limit: i64,
) -> Result<Vec<LibraryEntity>, String> {
    if !(1..=100000).contains(&limit) {
        return Err("limit must be between 1 and 100000".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let mut stmt = conn
        .prepare(
            "SELECT entity_type,id,payload,updated_at,sync_status,needs_sync,deleted_at
             FROM library_entities WHERE sync_status!='synced'
             ORDER BY updated_at LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let entities = stmt
        .query_map(params![limit], |row| {
            let payload: String = row.get(2)?;
            let payload = serde_json::from_str(&payload).map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    2,
                    rusqlite::types::Type::Text,
                    Box::new(error),
                )
            })?;
            Ok(LibraryEntity {
                entity_type: row.get(0)?,
                id: row.get(1)?,
                payload,
                updated_at: row.get(3)?,
                sync_status: row.get(4)?,
                needs_sync: row.get::<_, i64>(5)? != 0,
                deleted_at: row.get(6)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(entities)
}

#[tauri::command]
pub fn library_pending_playlist_tracks(
    state: State<'_, LibraryState>,
    limit: i64,
) -> Result<Vec<PlaylistTrack>, String> {
    if !(1..=100000).contains(&limit) {
        return Err("limit must be between 1 and 100000".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let mut stmt = conn
        .prepare(
            "SELECT playlist_id,track_id,payload,position,updated_at,sync_status,needs_sync,deleted_at
             FROM library_playlist_items WHERE sync_status!='synced'
             ORDER BY updated_at LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let tracks = stmt
        .query_map(params![limit], |row| {
            let json: String = row.get(2)?;
            let payload = serde_json::from_str(&json).map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    2,
                    rusqlite::types::Type::Text,
                    Box::new(error),
                )
            })?;
            Ok(PlaylistTrack {
                playlist_id: row.get(0)?,
                track_id: row.get(1)?,
                payload,
                position: row.get(3)?,
                updated_at: row.get(4)?,
                sync_status: row.get(5)?,
                needs_sync: row.get::<_, i64>(6)? != 0,
                deleted_at: row.get(7)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(tracks)
}

#[tauri::command]
pub fn library_mark_entities_synced(
    state: State<'_, LibraryState>,
    entities: Vec<SyncKey>,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for entity in entities {
        validate_entity(&entity.entity_type, &entity.id)?;
        match entity.sync_status.as_str() {
            "pending_create" | "pending_update" | "pending_delete" => {}
            status => return Err(format!("invalid pending sync status: {status}")),
        }
        let changed = if entity.sync_status == "pending_delete" {
            tx.execute(
                "UPDATE library_entities
                 SET needs_sync=0,sync_status='synced',remote_exists=0
                 WHERE entity_type=?1 AND id=?2 AND last_modified=?3
                  AND sync_status=?4",
                params![
                    entity.entity_type,
                    entity.id,
                    entity.updated_at,
                    entity.sync_status
                ],
            )
        } else {
            tx.execute(
                "UPDATE library_entities
                 SET needs_sync=0,sync_status='synced',remote_exists=1
                 WHERE entity_type=?1 AND id=?2 AND last_modified=?3
                   AND sync_status=?4",
                params![
                    entity.entity_type,
                    entity.id,
                    entity.updated_at,
                    entity.sync_status
                ],
            )
        }
        .map_err(|error| error.to_string())?;
        if changed == 0 {
            if entity.sync_status == "pending_delete" {
                tx.execute(
                    "UPDATE library_entities
                     SET remote_exists=0,
                         sync_status=CASE WHEN deleted_at IS NULL
                            THEN 'pending_create' ELSE 'synced' END,
                         needs_sync=CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END
                     WHERE entity_type=?1 AND id=?2 AND last_modified!=?3",
                    params![entity.entity_type, entity.id, entity.updated_at],
                )
            } else {
                tx.execute(
                    "UPDATE library_entities
                     SET remote_exists=1,
                         sync_status=CASE WHEN deleted_at IS NOT NULL
                            THEN 'pending_delete' ELSE 'pending_update' END,
                         needs_sync=1
                     WHERE entity_type=?1 AND id=?2 AND last_modified!=?3",
                    params![entity.entity_type, entity.id, entity.updated_at],
                )
            }
            .map_err(|error| error.to_string())?;
        }
    }
    tx.commit().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_mark_playlist_tracks_synced(
    state: State<'_, LibraryState>,
    tracks: Vec<PlaylistTrackKey>,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for track in tracks {
        match track.sync_status.as_str() {
            "pending_create" | "pending_update" | "pending_delete" => {}
            status => return Err(format!("invalid pending sync status: {status}")),
        }
        let changed = if track.sync_status == "pending_delete" {
            tx.execute(
                "UPDATE library_playlist_items
                 SET needs_sync=0,sync_status='synced',remote_exists=0
                 WHERE playlist_id=?1 AND track_id=?2 AND last_modified=?3
                   AND sync_status=?4",
                params![
                    track.playlist_id,
                    track.track_id,
                    track.updated_at,
                    track.sync_status
                ],
            )
        } else {
            tx.execute(
                "UPDATE library_playlist_items
                 SET needs_sync=0,sync_status='synced',remote_exists=1
                 WHERE playlist_id=?1 AND track_id=?2 AND last_modified=?3
                   AND sync_status=?4",
                params![
                    track.playlist_id,
                    track.track_id,
                    track.updated_at,
                    track.sync_status
                ],
            )
        }
        .map_err(|error| error.to_string())?;
        if changed == 0 {
            if track.sync_status == "pending_delete" {
                tx.execute(
                    "UPDATE library_playlist_items
                     SET remote_exists=0,
                         sync_status=CASE WHEN deleted_at IS NULL
                            THEN 'pending_create' ELSE 'synced' END,
                         needs_sync=CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END
                     WHERE playlist_id=?1 AND track_id=?2 AND last_modified!=?3",
                    params![
                        track.playlist_id,
                        track.track_id,
                        track.updated_at
                    ],
                )
            } else {
                tx.execute(
                    "UPDATE library_playlist_items
                     SET remote_exists=1,
                         sync_status=CASE WHEN deleted_at IS NOT NULL
                            THEN 'pending_delete' ELSE 'pending_update' END,
                         needs_sync=1
                     WHERE playlist_id=?1 AND track_id=?2 AND last_modified!=?3",
                    params![track.playlist_id, track.track_id, track.updated_at],
                )
            }
            .map_err(|error| error.to_string())?;
        }
    }
    tx.commit().map_err(|error| error.to_string())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistTrackKey {
    pub playlist_id: String,
    pub track_id: String,
    pub updated_at: i64,
    pub sync_status: String,
}

#[tauri::command]
pub fn library_delete_entity(
    state: State<'_, LibraryState>,
    entity_type: String,
    id: String,
) -> Result<(), String> {
    validate_entity(&entity_type, &id)?;
    let now = now_millis();
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    let changed = tx.execute(
        "UPDATE library_entities
         SET deleted_at=?1,updated_at=?1,last_modified=?1,
             needs_sync=remote_exists,
             sync_status=CASE WHEN remote_exists=1
                THEN 'pending_delete' ELSE 'synced' END
         WHERE entity_type=?2 AND id=?3",
        params![now, entity_type, id],
    )
    .map_err(|error| error.to_string())?;
    if changed == 0 {
        return Err(format!("library entity not found: {entity_type}/{id}"));
    }
    if entity_type == "playlist" {
        tx.execute(
            "UPDATE library_playlist_items
             SET deleted_at=?1,updated_at=?1,last_modified=?1,
                 needs_sync=remote_exists,
                 sync_status=CASE WHEN remote_exists=1
                    THEN 'pending_delete' ELSE 'synced' END
             WHERE playlist_id=?2 AND deleted_at IS NULL",
            params![now, id],
        )
        .map_err(|error| error.to_string())?;
    }
    enqueue(&tx, &entity_type, &id, "delete", now)?;
    tx.commit().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_queue_entity_delete(
    state: State<'_, LibraryState>,
    entity_type: String,
    id: String,
    deleted_at: i64,
) -> Result<(), String> {
    validate_entity(&entity_type, &id)?;
    if deleted_at <= 0 {
        return Err("a valid deletion timestamp is required".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    tx.execute(
        r#"
        INSERT INTO library_entities(
            entity_type,id,payload,sync_status,needs_sync,remote_exists,deleted_at,
            created_at,updated_at,last_modified
        ) VALUES(?1,?2,'{}','pending_delete',1,1,?3,?3,?3,?3)
        ON CONFLICT(entity_type,id) DO UPDATE SET
            sync_status='pending_delete',
            needs_sync=1,
            remote_exists=1,
            deleted_at=excluded.deleted_at,
            updated_at=excluded.updated_at,
            last_modified=excluded.last_modified
        WHERE library_entities.sync_status='synced'
        "#,
        params![entity_type, id, deleted_at],
    )
    .map_err(|error| error.to_string())?;
    if entity_type == "playlist" {
        tx.execute(
            "UPDATE library_playlist_items
             SET deleted_at=?1,updated_at=?1,last_modified=?1,
             needs_sync=remote_exists,
             sync_status=CASE WHEN remote_exists=1
                THEN 'pending_delete' ELSE 'synced' END
         WHERE playlist_id=?2 AND deleted_at IS NULL",
            params![deleted_at, id],
        )
        .map_err(|error| error.to_string())?;
    }
    tx.commit().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_queue_playlist_track_delete(
    state: State<'_, LibraryState>,
    playlist_id: String,
    track_id: String,
    deleted_at: i64,
) -> Result<(), String> {
    if playlist_id.is_empty() || track_id.is_empty() || deleted_at <= 0 {
        return Err("valid playlist id, track id, and deletion timestamp are required".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    conn.execute(
        r#"
        INSERT INTO library_playlist_items(
            playlist_id,track_id,payload,position,sync_status,needs_sync,remote_exists,
            deleted_at,updated_at,last_modified
        ) VALUES(?1,?2,'{}',0,'pending_delete',1,1,?3,?3,?3)
        ON CONFLICT(playlist_id,track_id) DO UPDATE SET
            sync_status='pending_delete',
            needs_sync=1,
            remote_exists=1,
            deleted_at=excluded.deleted_at,
            updated_at=excluded.updated_at,
            last_modified=excluded.last_modified
        WHERE library_playlist_items.sync_status='synced'
        "#,
        params![playlist_id, track_id, deleted_at],
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn library_get_last_sync(
    state: State<'_, LibraryState>,
    user_id: String,
) -> Result<i64, String> {
    if user_id.is_empty() {
        return Err("user id is required".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    conn.query_row(
        "SELECT last_sync_date FROM library_sync_metadata WHERE user_id=?1",
        params![user_id],
        |row| row.get(0),
    )
    .optional()
    .map_err(|error| error.to_string())
    .map(|value| value.unwrap_or(0))
}

#[tauri::command]
pub fn library_set_last_sync(
    state: State<'_, LibraryState>,
    user_id: String,
    last_sync_date: i64,
) -> Result<(), String> {
    if user_id.is_empty() || last_sync_date <= 0 {
        return Err("valid user id and sync date are required".into());
    }
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    conn.execute(
        "INSERT INTO library_sync_metadata(user_id,last_sync_date,updated_at)
         VALUES(?1,?2,?2)
         ON CONFLICT(user_id) DO UPDATE SET
            last_sync_date=excluded.last_sync_date,
            updated_at=excluded.updated_at",
        params![user_id, last_sync_date],
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn library_acquire_sync_lock(
    state: State<'_, LibraryState>,
    user_id: String,
    token: String,
    now: i64,
    lease_ms: i64,
) -> Result<bool, String> {
    if user_id.is_empty() || token.is_empty() || lease_ms <= 0 {
        return Err("valid user id, token, and lease are required".into());
    }
    let expires_at = now
        .checked_add(lease_ms)
        .ok_or_else(|| "sync lock lease overflow".to_string())?;
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let changed = conn.execute(
        "INSERT INTO library_sync_locks(user_id,token,expires_at)
         VALUES(?1,?2,?3)
         ON CONFLICT(user_id) DO UPDATE SET
            token=excluded.token,
            expires_at=excluded.expires_at
         WHERE library_sync_locks.expires_at<=?4",
        params![user_id, token, expires_at, now],
    )
    .map_err(|error| error.to_string())?;
    Ok(changed == 1)
}

#[tauri::command]
pub fn library_release_sync_lock(
    state: State<'_, LibraryState>,
    user_id: String,
    token: String,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    conn.execute(
        "DELETE FROM library_sync_locks WHERE user_id=?1 AND token=?2",
        params![user_id, token],
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

fn validate_entity(entity_type: &str, id: &str) -> Result<(), String> {
    if !matches!(entity_type, "album" | "artist" | "playlist") {
        return Err(format!("unsupported library entity type: {entity_type}"));
    }
    if id.is_empty() || id.len() > 512 {
        return Err("entity id must be 1-512 characters".into());
    }
    Ok(())
}

fn library_track(conn: &Connection, id: &str) -> Result<LibraryTrack, LibraryError> {
    conn.query_row(
        "SELECT id,title,artist,album,duration_ms,thumbnail_url,is_liked,
                playlist_id,last_played_at,local_cache_path,sync_status,
                deleted_at,created_at,updated_at,needs_sync,last_modified
         FROM library_items
         WHERE id=?1",
        params![id],
        |row| {
            Ok(LibraryTrack {
                id: row.get(0)?,
                title: row.get(1)?,
                artist: row.get(2)?,
                album: row.get(3)?,
                duration_ms: row.get(4)?,
                thumbnail_url: row.get(5)?,
                is_liked: row.get::<_, i64>(6)? != 0,
                playlist_id: row.get(7)?,
                last_played_at: row.get(8)?,
                local_cache_path: row.get(9)?,
                sync_status: row.get(10)?,
                deleted_at: row.get(11)?,
                created_at: row.get(12)?,
                updated_at: row.get(13)?,
                needs_sync: row.get::<_, i64>(14)? != 0,
                last_modified: row.get(15)?,
            })
        },
    )
    .map_err(LibraryError::Database)
}

fn enqueue(
    conn: &Connection,
    entity_type: &str,
    entity_id: &str,
    operation: &str,
    updated_at: i64,
) -> Result<(), String> {
    conn.execute(
        r#"
        INSERT INTO sync_queue(
            entity_type,entity_id,operation,payload,updated_at,
            attempts,next_retry_at,last_error
        ) VALUES(?1,?2,?3,'{}',?4,0,0,NULL)
        ON CONFLICT(entity_type,entity_id) DO UPDATE SET
            operation=excluded.operation,
            payload=excluded.payload,
            updated_at=excluded.updated_at,
            next_retry_at=0,
            last_error=NULL
        "#,
        params![entity_type, entity_id, operation, updated_at],
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_existing_rows_to_delta_sync_states() {
        let conn = Connection::open_in_memory().expect("open in-memory database");
        conn.execute_batch(
            r#"
            CREATE TABLE library_items (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist TEXT NOT NULL DEFAULT '',
                album TEXT,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                thumbnail_url TEXT,
                is_liked INTEGER NOT NULL DEFAULT 0,
                playlist_id TEXT,
                last_played_at INTEGER,
                local_cache_path TEXT,
                sync_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK(sync_status IN ('pending','synced','conflict')),
                legacy_exists INTEGER NOT NULL DEFAULT 0,
                deleted_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                needs_sync INTEGER NOT NULL DEFAULT 1,
                last_modified INTEGER NOT NULL
            );
            INSERT INTO library_items(id,title,is_liked,created_at,updated_at,needs_sync,last_modified)
                VALUES('created','New song',1,10,10,1,10);
            INSERT INTO library_items(id,title,is_liked,created_at,updated_at,needs_sync,last_modified)
                VALUES('updated','Changed song',1,10,20,1,20);
            INSERT INTO library_items(id,title,is_liked,created_at,updated_at,needs_sync,last_modified,deleted_at)
                VALUES('deleted','Removed song',0,10,30,1,30,30);
            INSERT INTO library_items(id,title,is_liked,created_at,updated_at,needs_sync,last_modified,sync_status)
                VALUES('synced','Synced song',1,10,40,0,40,'synced');
            INSERT INTO library_items(
                id,title,is_liked,created_at,updated_at,needs_sync,last_modified,
                sync_status,legacy_exists
            ) VALUES('legacy','Imported song',1,10,15,0,15,'synced',1);

            CREATE TABLE library_entities (
                entity_type TEXT NOT NULL,
                id TEXT NOT NULL,
                payload TEXT NOT NULL,
                sync_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK(sync_status IN ('pending','synced','conflict')),
                needs_sync INTEGER NOT NULL DEFAULT 1,
                deleted_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                last_modified INTEGER NOT NULL,
                PRIMARY KEY(entity_type,id)
            );
            CREATE TABLE library_playlist_items (
                playlist_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                payload TEXT NOT NULL,
                position INTEGER NOT NULL,
                sync_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK(sync_status IN ('pending','synced','conflict')),
                needs_sync INTEGER NOT NULL DEFAULT 1,
                deleted_at INTEGER,
                updated_at INTEGER NOT NULL,
                last_modified INTEGER NOT NULL,
                PRIMARY KEY(playlist_id,track_id)
            );
            "#,
        )
        .expect("create legacy schema");

        migrate(&conn).expect("migrate legacy schema");

        let mut stmt = conn
            .prepare("SELECT id,sync_status,remote_exists FROM library_items ORDER BY id")
            .expect("prepare status query");
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    (
                        row.get::<_, String>(1)?,
                        row.get::<_, i64>(2)? != 0,
                    ),
                ))
            })
            .expect("query statuses")
            .collect::<Result<std::collections::HashMap<_, _>, _>>()
            .expect("collect statuses");
        assert_eq!(rows["created"], ("pending_create".into(), false));
        assert_eq!(rows["updated"], ("pending_update".into(), true));
        assert_eq!(rows["deleted"], ("pending_delete".into(), true));
        assert_eq!(rows["synced"], ("synced".into(), true));
        assert_eq!(rows["legacy"], ("pending_create".into(), false));

        let columns = {
            let mut stmt = conn
                .prepare("PRAGMA table_info(library_items)")
                .expect("prepare column query");
            stmt.query_map([], |row| row.get::<_, String>(1))
                .expect("query columns")
                .collect::<Result<std::collections::HashSet<_>, _>>()
                .expect("collect columns")
        };
        assert!(columns.contains("purged_at"));
        assert!(!columns.contains("legacy_exists"));
    }

    #[test]
    fn acknowledged_delete_marks_track_purged_and_clears_remote_state() {
        let conn = Connection::open_in_memory().expect("open in-memory database");
        conn.execute_batch(
            r#"
            CREATE TABLE library_items(
                id TEXT PRIMARY KEY,
                sync_status TEXT NOT NULL,
                needs_sync INTEGER NOT NULL,
                remote_exists INTEGER NOT NULL,
                is_liked INTEGER NOT NULL,
                deleted_at INTEGER,
                purged_at INTEGER,
                last_modified INTEGER NOT NULL
            );
            CREATE TABLE sync_queue(
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL
            );
            INSERT INTO library_items
                (id,sync_status,needs_sync,remote_exists,is_liked,deleted_at,last_modified)
                VALUES('song-1','pending_delete',1,1,0,200,200);
            INSERT INTO sync_queue(entity_type,entity_id) VALUES('track','song-1');
            "#,
        )
        .expect("create minimal sync schema");

        mark_track_sync_result(
            &conn,
            &TrackSyncKey {
                id: "song-1".into(),
                last_modified: 200,
                sync_status: "pending_delete".into(),
            },
        )
        .expect("mark remote delete complete");

        let state: (i64, String, i64, i64, Option<i64>, Option<i64>, i64) = conn
            .query_row(
                "SELECT COUNT(*),sync_status,is_liked,remote_exists,deleted_at,purged_at,needs_sync
                 FROM library_items WHERE id='song-1'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                    ))
                },
            )
            .expect("read purged track");
        assert_eq!(state.0, 1);
        assert_eq!(state.1, "synced");
        assert_eq!(state.2, 0);
        assert_eq!(state.3, 0);
        assert_eq!(state.4, None);
        assert!(state.5.is_some());
        assert_eq!(state.6, 0);
    }
}
