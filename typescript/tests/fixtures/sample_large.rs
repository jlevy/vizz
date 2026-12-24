//! Representative Rust module fixture for VizDoc DisplayList and TileCache tests.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

/// Traversal budget for a single indexed scan pass.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScanBudget {
    pub max_files: usize,
    pub max_depth: usize,
    pub follow_links: bool,
}

impl Default for ScanBudget {
    fn default() -> Self {
        Self {
            max_files: 100_000,
            max_depth: 64,
            follow_links: false,
        }
    }
}

/// Classification outcome for an indexed entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    Directory,
    File,
    Symlink,
    Other,
}

/// Deterministic identity key for a repository node.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct NodeId(pub String);

/// Snapshot record stored in the in-memory index.
#[derive(Debug, Clone)]
pub struct IndexRecord {
    pub id: NodeId,
    pub rel_path: PathBuf,
    pub kind: EntryKind,
    pub bytes: u64,
    pub lines: usize,
}

/// Core storage contract implemented by concrete index backends.
pub trait IndexStore {
    fn insert(&mut self, record: IndexRecord) -> Option<IndexRecord>;
    fn get(&self, id: &NodeId) -> Option<&IndexRecord>;
    fn len(&self) -> usize;
    fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Ordered in-memory index keyed by normalized relative path.
#[derive(Debug, Default)]
pub struct MemoryIndex {
    records: BTreeMap<String, IndexRecord>,
    by_kind: HashMap<String, usize>,
}

impl MemoryIndex {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn total_bytes(&self) -> u64 {
        self.records.values().map(|rec| rec.bytes).sum()
    }

    pub fn total_lines(&self) -> usize {
        self.records.values().map(|rec| rec.lines).sum()
    }

    pub fn iter(&self) -> impl Iterator<Item = (&String, &IndexRecord)> {
        self.records.iter()
    }

    pub fn filter_prefix<'a>(&'a self, prefix: &'a str) -> Vec<&'a IndexRecord> {
        self.records
            .iter()
            .filter(|(k, _)| k.starts_with(prefix))
            .map(|(_, v)| v)
            .collect()
    }

    pub fn record_kind_stat(&mut self, label: &str) {
        *self.by_kind.entry(label.to_string()).or_insert(0) += 1;
    }

    pub fn summary_counts(&self) -> (usize, u64, usize) {
        (self.records.len(), self.total_bytes(), self.total_lines())
    }
}

impl IndexStore for MemoryIndex {
    fn insert(&mut self, record: IndexRecord) -> Option<IndexRecord> {
        let key = record.id.0.clone();
        self.records.insert(key, record)
    }

    fn get(&self, id: &NodeId) -> Option<&IndexRecord> {
        self.records.get(&id.0)
    }

    fn len(&self) -> usize {
        self.records.len()
    }
}

/// Compute a normalized forward-slash relative path for cross-platform keys.
pub fn normalize_rel_path(root: &Path, path: &Path) -> Option<String> {
    let stripped = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for comp in stripped.components() {
        parts.push(comp.as_os_str().to_string_lossy().into_owned());
    }
    Some(parts.join("/"))
}

/// Aggregate file records into directory roll-up totals.
pub fn compute_dir_totals(index: &MemoryIndex) -> BTreeMap<String, u64> {
    let mut totals = BTreeMap::new();
    for (_, rec) in index.iter() {
        if let Some(parent) = rec.rel_path.parent() {
            let key = parent.to_string_lossy().into_owned();
            *totals.entry(key).or_insert(0) += rec.bytes;
        }
    }
    totals
}

/// Rank top heavy files deterministically by descending bytes, then path.
pub fn top_heavy_files(index: &MemoryIndex, limit: usize) -> Vec<&IndexRecord> {
    let mut rows: Vec<&IndexRecord> = index
        .iter()
        .map(|(_, rec)| rec)
        .filter(|rec| rec.kind == EntryKind::File)
        .collect();
    rows.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.id.0.cmp(&b.id.0)));
    rows.truncate(limit);
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn budget_defaults_are_bounded() {
        let b = ScanBudget::default();
        assert_eq!(b.max_files, 100_000);
        assert!(!b.follow_links);
    }

    #[test]
    fn memory_index_tracks_totals() {
        let mut idx = MemoryIndex::new();
        idx.insert(IndexRecord {
            id: NodeId("src/lib.rs".into()),
            rel_path: PathBuf::from("src/lib.rs"),
            kind: EntryKind::File,
            bytes: 512,
            lines: 24,
        });
        assert_eq!(idx.len(), 1);
        assert_eq!(idx.total_bytes(), 512);
        assert_eq!(idx.total_lines(), 24);
    }
}
