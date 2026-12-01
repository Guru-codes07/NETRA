import { useState } from "react";
import "./App.css";
import GraphView from "./GraphView";
import ChatPanel from "./ChatPanel";
import TimelinePanel from "./TimelinePanel";
import WatchlistPanel from "./WatchlistPanel";
import NotesPanel from "./NotesPanel";
import PathFinderPanel from "./PathFinderPanel";
import CasesPage from "./CasesPage";
import DashboardPage from "./DashboardPage";
import {
  searchPerson,
  getPersonNetwork,
  detectCluster,
  precomputeRisk,
  addToWatchlist,
  removeFromWatchlist,
} from "./api";

// Map Cytoscape node type → the property key that holds its business ID,
// used when opening a Notes panel for non-Person entity types.
const ENTITY_ID_KEY = {
  person: "person_id",
  phone: "phone_number",
  account: "account_id",
  vehicle: "vehicle_id",
  case: "case_id",
};

export default function App() {
  // ── View ──────────────────────────────────────────────────────────────
  const [view, setView] = useState("dashboard"); // "graph" | "cases" | "dashboard"

  // THE FIX: pendingCaseId is lifted here so onViewCase can set it and
  // pass it down to CasesPage, which auto-selects it on mount.
  const [pendingCaseId, setPendingCaseId] = useState(null);

  // ── Graph state ───────────────────────────────────────────────────────
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [selectedNode, setSelectedNode] = useState(null);
  const [highlightIds, setHighlightIds] = useState([]);

  // ── Search state ──────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState(null); // null = not yet searched
  const [searching, setSearching] = useState(false);

  // ── Sidebar panel state ───────────────────────────────────────────────
  const [showTimeline, setShowTimeline] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [watchlistRefreshKey, setWatchlistRefreshKey] = useState(0);

  // ── Risk scoring ──────────────────────────────────────────────────────
  const [scoringLoading, setScoringLoading] = useState(false);

  // ── Handlers ──────────────────────────────────────────────────────────

  async function handleSearch(e) {
    e.preventDefault();
    const term = searchQuery.trim();
    if (!term) return;
    setSearching(true);
    try {
      const data = await searchPerson(term);
      setSearchResults(data.results);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function handleViewPersonNetwork(personId) {
    setView("graph");
    setSelectedNode(null);
    setShowTimeline(false);
    setHighlightIds([]);
    try {
      const data = await getPersonNetwork(personId);
      setNodes(data.nodes);
      setEdges(data.edges);
    } catch {
      /* backend error — graph stays empty */
    }
  }

  async function handleDetectCluster() {
    setView("graph");
    setSelectedNode(null);
    setShowTimeline(false);
    try {
      const data = await detectCluster();
      setNodes(data.nodes);
      setEdges(data.edges);
      setHighlightIds(data.person_ids || []);
    } catch {
      /* ignore */
    }
  }

  async function handleComputeRisk() {
    setScoringLoading(true);
    try {
      await precomputeRisk();
      // Reload the current person's network so risk colours update live.
      if (selectedNode?.personId) {
        const data = await getPersonNetwork(selectedNode.personId);
        setNodes(data.nodes);
        setEdges(data.edges);
      }
    } catch {
      /* ignore */
    } finally {
      setScoringLoading(false);
    }
  }

  function handleNodeClick(nodeData) {
    setSelectedNode(nodeData);
    setShowTimeline(false);
  }

  async function handleWatchlistToggle() {
    if (!selectedNode?.personId) return;
    try {
      if (selectedNode.onWatchlist) {
        await removeFromWatchlist(selectedNode.personId);
        setSelectedNode((prev) => ({ ...prev, onWatchlist: false }));
      } else {
        await addToWatchlist(selectedNode.personId);
        setSelectedNode((prev) => ({ ...prev, onWatchlist: true }));
      }
      setWatchlistRefreshKey((k) => k + 1);
      // Reload graph so the gold watchlist ring appears/disappears immediately.
      const data = await getPersonNetwork(selectedNode.personId);
      setNodes(data.nodes);
      setEdges(data.edges);
    } catch {
      /* ignore */
    }
  }

  // THE FIX: set pendingCaseId *before* switching view so CasesPage
  // receives it on its very first render and can auto-select.
  function handleViewCase(caseId) {
    setPendingCaseId(caseId);
    setView("cases");
  }

  function handleSwitchToCases() {
    // Manual nav from topbar — no auto-select wanted.
    setPendingCaseId(null);
    setView("cases");
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  function getEntityIdForNotes(nodeData) {
    const type = nodeData.type?.toLowerCase();
    const key = ENTITY_ID_KEY[type];
    return key ? nodeData.properties[key] : nodeData.id;
  }

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <div className="app-shell">
      {/* ── Top bar ── */}
      <div className="topbar">
        <div className="brand">
          <span className="brand-name">NETRA</span>
          <span className="brand-sub">Network Entity Tracking &amp; Relationship Analysis</span>
        </div>

        <div className="view-switcher">
          <button
            className={view === "dashboard" ? "active" : ""}
            onClick={() => setView("dashboard")}
          >
            Dashboard
          </button>
          <button
            className={view === "graph" ? "active" : ""}
            onClick={() => setView("graph")}
          >
            Graph
          </button>
          <button
            className={view === "cases" ? "active" : ""}
            onClick={handleSwitchToCases}
          >
            Cases
          </button>
        </div>

        {view === "graph" && (
          <>
            <form className="search-form" onSubmit={handleSearch}>
              <input
                type="text"
                placeholder="Search person by name…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" disabled={searching}>
                {searching ? "…" : "Search"}
              </button>
            </form>
            <button className="detect-btn" onClick={handleDetectCluster}>
              Detect Cluster
            </button>
            <button
              className="detect-btn"
              onClick={handleComputeRisk}
              disabled={scoringLoading}
            >
              {scoringLoading ? "Scoring…" : "Compute Risk Scores"}
            </button>
            <button className="detect-btn" onClick={() => setShowChat((v) => !v)}>
              AI Assistant
            </button>
          </>
        )}
      </div>

      {/* ── Dashboard view ── */}
      {view === "dashboard" && (
        <DashboardPage
          onViewPersonNetwork={handleViewPersonNetwork}
          onViewCase={handleViewCase}
        />
      )}

      {/* ── Cases view ── */}
      {view === "cases" && (
        <CasesPage
          initialCaseId={pendingCaseId}
          onViewPersonNetwork={handleViewPersonNetwork}
        />
      )}

      {/* ── Graph view ── */}
      {view === "graph" && (
        <div className="body">
          {/* Sidebar */}
          <div className="sidebar">
            {/* Search results */}
            {searchResults !== null && (
              <div className="panel">
                <h3>Search Results ({searchResults.length})</h3>
                {searchResults.length === 0 && (
                  <p className="muted">No matches found.</p>
                )}
                <ul className="result-list">
                  {searchResults.map((p) => (
                    <li
                      key={p.person_id}
                      onClick={() => handleViewPersonNetwork(p.person_id)}
                    >
                      <strong>{p.name}</strong>
                      <span className="muted">
                        {p.city}, age {p.age}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Selected node detail */}
            {selectedNode && (
              <div className="panel">
                <h3>
                  {selectedNode.type}: {selectedNode.label}
                </h3>

                <ul className="detail-list">
                  {Object.entries(selectedNode.properties).map(
                    ([k, v]) =>
                      v !== null &&
                      v !== undefined && (
                        <li key={k}>
                          <span className="detail-key">
                            {k.replace(/_/g, " ")}
                          </span>
                          <span className="detail-value">{String(v)}</span>
                        </li>
                      )
                  )}
                </ul>

                {selectedNode.type === "Person" && (
                  <>
                    <button
                      className="timeline-btn"
                      onClick={() => setShowTimeline(true)}
                    >
                      View Timeline
                    </button>

                    <button
                      className={`watchlist-btn ${
                        selectedNode.onWatchlist ? "active" : ""
                      }`}
                      onClick={handleWatchlistToggle}
                    >
                      {selectedNode.onWatchlist
                        ? "★ On Watchlist"
                        : "☆ Add to Watchlist"}
                    </button>

                    <PathFinderPanel
                      fromPersonId={selectedNode.personId}
                      fromLabel={selectedNode.label}
                      onPathFound={(data) => {
                        setNodes(data.graph.nodes);
                        setEdges(data.graph.edges);
                        setHighlightIds(data.person_ids || []);
                      }}
                      onClear={() => {
                        setNodes([]);
                        setEdges([]);
                        setHighlightIds([]);
                      }}
                    />
                  </>
                )}

                {/* Notes for the selected entity */}
                <NotesPanel
                  entityType={selectedNode.type.toLowerCase()}
                  entityId={getEntityIdForNotes(selectedNode)}
                  entityLabel={selectedNode.label}
                />
              </div>
            )}

            {/* Timeline */}
            {showTimeline && selectedNode?.type === "Person" && (
              <TimelinePanel
                personId={selectedNode.personId}
                personName={selectedNode.label}
                onClose={() => setShowTimeline(false)}
              />
            )}

            {/* Watchlist */}
            <WatchlistPanel
              onViewPersonNetwork={handleViewPersonNetwork}
              refreshKey={watchlistRefreshKey}
            />
          </div>

          {/* Graph canvas */}
          <div className="graph-area">
            {nodes.length === 0 ? (
              <div className="empty-state">
                <p>Search for a person or detect a cluster to explore the network.</p>
              </div>
            ) : (
              <GraphView
                nodes={nodes}
                edges={edges}
                highlightIds={highlightIds}
                onNodeClick={handleNodeClick}
              />
            )}
          </div>

          {/* Floating AI chat panel */}
          <ChatPanel open={showChat} onClose={() => setShowChat(false)} />
        </div>
      )}
    </div>
  );
}
