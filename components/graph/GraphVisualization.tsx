"use client";

import cytoscape, {
  type Core,
  type EdgeSingular,
  type NodeSingular,
} from "cytoscape";
import coseBilkent from "cytoscape-cose-bilkent";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GraphVisualizationProps } from "@/types";

// Register the layout
if (typeof cytoscape === "function") {
  cytoscape.use(coseBilkent);
}

export function GraphVisualization({
  graphData,
  onNodeClick,
  onEdgeClick,
  height = 600,
  width,
  showNodeLabels = true,
}: GraphVisualizationProps & {
  showNodeLabels?: boolean;
}) {
  const cyRef = useRef<HTMLDivElement>(null);
  const cyInstanceRef = useRef<Core | null>(null);
  const [loading, setLoading] = useState(true);
  const [_selectedNode, setSelectedNode] = useState<string | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const showNodeLabelsRef = useRef(showNodeLabels);

  // Read through refs so that new handler functions on a parent re-render
  // don't tear down the graph and run the layout again
  const onNodeClickRef = useRef(onNodeClick);
  const onEdgeClickRef = useRef(onEdgeClick);
  useEffect(() => {
    onNodeClickRef.current = onNodeClick;
    onEdgeClickRef.current = onEdgeClick;
  });

  const getNodeLabel = useCallback((node: any) => {
    switch (node.type) {
      case "Document":
        return node.filename || "Document";
      case "Chunk":
        return `Chunk ${node.chunkIndex || ""}`;
      case "Entity":
        return node.name || "Entity";
      case "Topic":
        return node.name || "Topic";
      default:
        return node.id || "Node";
    }
  }, []);

  // Similarity links show their score, e.g. "DOCUMENT SIMILAR TO 74%"
  const getEdgeLabel = useCallback((edge: any) => {
    const name = edge.type.replaceAll("_", " ");
    return edge.type.endsWith("SIMILAR_TO") && edge.similarity
      ? `${name} ${Math.round(edge.similarity * 100)}%`
      : name;
  }, []);

  useEffect(() => {
    if (!cyRef.current || !graphData) return;

    setLoading(true);


    // Cytoscape throws on an edge whose source/target node is missing or on a
    // duplicate element id, which would blank the whole graph — drop those.
    const nodeIds = new Set(graphData.nodes.map((node) => node.id));
    const edgesById = new Map<string, (typeof graphData.edges)[number]>();
    for (const edge of graphData.edges) {
      if (!nodeIds.has(edge.startNodeId) || !nodeIds.has(edge.endNodeId)) continue;
      edgesById.set(`${edge.startNodeId}-${edge.endNodeId}-${edge.type}`, edge);
    }
    const validEdges = Array.from(edgesById.entries());

    // Compute degree for each node so important entities render larger
    const degreeMap = new Map<string, number>();
    for (const [, edge] of validEdges) {
      degreeMap.set(edge.startNodeId, (degreeMap.get(edge.startNodeId) || 0) + 1);
      degreeMap.set(edge.endNodeId, (degreeMap.get(edge.endNodeId) || 0) + 1);
    }

    // Transform data for Cytoscape
    const elements = [
      // Nodes
      ...graphData.nodes.map((node) => ({
        data: {
          ...node,
          label: getNodeLabel(node),
          degree: degreeMap.get(node.id) || 1,
        },
      })),
      // Edges - Now using consistent startNodeId/endNodeId from Neo4j
      ...validEdges.map(([id, edge]) => ({
        data: {
          ...edge,
          id,
          source: edge.startNodeId,
          target: edge.endNodeId,
          label: getEdgeLabel(edge),
        },
      })),
    ];

    // Initialize Cytoscape
    const cy = cytoscape({
      container: cyRef.current,
      elements,
      style: [
        // Node styles — base (labels hidden by default for cleaner view)
        {
          selector: "node",
          style: {
            "background-color": "#666",
            label: "",
            "text-valign": "bottom",
            "text-margin-y": 4,
            "text-halign": "center",
            "font-size": "11px",
            "font-weight": 600,
            "text-outline-width": 2,
            "text-outline-color": "#fff",
            color: "#1f2937",
            width: "45px",
            height: "45px",
            shape: "ellipse",
          },
        },
        // Document and Topic nodes always show labels (fewer of them, high-level)
        {
          selector: 'node[type="Document"], node[type="Topic"]',
          style: {
            label: "data(label)",
          },
        },
        // Document nodes
        {
          selector: 'node[type="Document"]',
          style: {
            "background-color": "#3B82F6",
            width: "60px",
            height: "60px",
            "font-size": "12px",
          },
        },
        // Chunk nodes
        {
          selector: 'node[type="Chunk"]',
          style: {
            "background-color": "#10B981",
            width: "32px",
            height: "32px",
          },
        },
        // Entity nodes — scale size by degree (more connections = bigger)
        {
          selector: 'node[type="Entity"]',
          style: {
            "background-color": "#8B5CF6",
            width: "mapData(degree, 1, 12, 32, 64)",
            height: "mapData(degree, 1, 12, 32, 64)",
          },
        },
        // Entity subcategories — color only, circles
        {
          selector: 'node[type="Entity"][category="PERSON"]',
          style: { "background-color": "#F59E0B" },
        },
        {
          selector: 'node[type="Entity"][category="ORGANIZATION"]',
          style: { "background-color": "#EF4444" },
        },
        {
          selector: 'node[type="Entity"][category="LOCATION"]',
          style: { "background-color": "#06B6D4" },
        },
        // Topic nodes
        {
          selector: 'node[type="Topic"]',
          style: {
            "background-color": "#DB2777",
            width: "55px",
            height: "55px",
            "font-size": "11px",
          },
        },
        // Selected node
        {
          selector: "node:selected",
          style: {
            "border-width": 3,
            "border-color": "#FCD34D",
            "border-opacity": 1,
          },
        },
        // Edge styles - Conditional labels
        {
          selector: "edge",
          style: {
            width: 2, // Slightly thinner for less clutter
            "line-color": "#9CA3AF", // Subtle gray color
            "target-arrow-color": "#9CA3AF",
            "target-arrow-shape": "triangle",
            "arrow-scale": 1.2,
            "curve-style": "bezier",
            label: "", // Controlled via separate effect for live updates
            "font-size": "9px",
            "font-weight": "bold",
            "text-outline-width": 2,
            "text-outline-color": "#fff",
            color: "#4B5563",
            opacity: 0.7,
          },
        },
        // (Edge hover highlighting is handled by real mouseover/mouseout
        // listeners below — Cytoscape core has no ":hover" pseudo-selector.)
        // Structural edges — light, recede to background
        {
          selector: 'edge[type="CONTAINS"], edge[type="MENTIONS"]',
          style: {
            "line-color": "#94A3B8",
            "target-arrow-color": "#94A3B8",
            width: 1.5,
            opacity: 0.6,
          },
        },
        // Semantic edges — meaningful relationships
        {
          selector: 'edge[type="COOCCURS_WITH"], edge[type="SIMILAR_TO"], edge[type="SAME_AS"], edge[type="DOCUMENT_SIMILAR_TO"], edge[type="CATEGORIZES"], edge[type="PROFESSIONAL_SIMILARITY"], edge[type="INDUSTRY_SIMILARITY"], edge[type="GEOGRAPHIC_CONTAINMENT"]',
          style: {
            "line-color": "#6366F1",
            "target-arrow-color": "#6366F1",
            width: 2,
            opacity: 0.75,
            "line-style": "solid",
          },
        },
        // Selected edge
        {
          selector: "edge:selected",
          style: {
            width: 4,
            "line-color": "#FCD34D",
            "target-arrow-color": "#FCD34D",
          },
        },
      ],
      layout: {
        name: "cose-bilkent",
        animate: true,
        animationDuration: 2000,
        fit: true,
        padding: 50, // More padding for breathing room
        nodeDimensionsIncludeLabels: true,
        idealEdgeLength: 120, // Longer edges for better spacing
        edgeElasticity: 0.3, // Less elastic for cleaner layout
        nestingFactor: 0.1,
        gravity: 0.4, // Moderate gravity
        numIter: 4000, // More iterations for better layout
        tile: false,
        randomize: false,
        nodeRepulsion: 8000, // Higher repulsion to prevent overlap
        // Quality settings
        quality: "default",
        step: "all",
        // Additional spacing controls
        gravityRangeCompound: 1.5,
        gravityCompound: 1.0,
        gravityRange: 3.8,
      } as any,
    });

    // Event handlers
    cy.on("tap", "node", (evt) => {
      const node = evt.target as NodeSingular;
      const nodeId = node.id();
      setSelectedNode(nodeId);
      onNodeClickRef.current?.(nodeId, node.data("type"));
    });

    cy.on("tap", "edge", (evt) => {
      const edge = evt.target as EdgeSingular;
      const edgeId = edge.id();
      onEdgeClickRef.current?.(edgeId);
    });

    // Clear selection when clicking on background
    cy.on("tap", (evt) => {
      if (evt.target === cy) {
        setSelectedNode(null);
        cy.$(":selected").unselect();
      }
    });

    // Entity/Chunk labels: shown always when the toggle is on, otherwise
    // only while hovering (progressive disclosure for dense graphs). Bypass
    // styles need the resolved value here, not the "data(label)" mapper
    // syntax — that mapper form only resolves for stylesheet rules.
    cy.nodes('[type="Entity"], [type="Chunk"]').forEach((node) => {
      node.style("label", showNodeLabelsRef.current ? node.data("label") : "");
    });
    cy.on("mouseover", 'node[type="Entity"], node[type="Chunk"]', (evt) => {
      const node = evt.target as NodeSingular;
      node.style("label", node.data("label"));
    });
    cy.on("mouseout", 'node[type="Entity"], node[type="Chunk"]', (evt) => {
      if (showNodeLabelsRef.current) return;
      const node = evt.target as NodeSingular;
      node.style("label", "");
    });

    // Edge hover — highlight + reveal label. Cytoscape core has no real
    // pointer-driven ":hover" pseudo-selector (an "edge:hover" stylesheet
    // rule silently matches every edge, permanently), so this has to be
    // done with genuine mouseover/mouseout listeners instead.
    cy.on("mouseover", "edge", (evt) => {
      const edge = evt.target as EdgeSingular;
      edge.style({
        width: 3,
        "line-color": "#6366F1",
        "target-arrow-color": "#6366F1",
        opacity: 1,
        label: edge.data("label"),
        "font-size": "10px",
        color: "#1E293B",
      });
    });
    cy.on("mouseout", "edge", (evt) => {
      const edge = evt.target as EdgeSingular;
      edge.removeStyle("width line-color target-arrow-color opacity font-size color");
      edge.style("label", "");
    });

    // Opening or closing the side panel resizes the canvas; keep it all in view
    cy.on("resize", () => {
      cy.fit(undefined, 50);
    });

    cyInstanceRef.current = cy;

    setLoading(false);

    // Cleanup
    return () => {
      if (cyInstanceRef.current) {
        cyInstanceRef.current.destroy();
        cyInstanceRef.current = null;
      }
    };
  }, [graphData, getNodeLabel, getEdgeLabel]);

  // Update Entity/Chunk node labels on the live instance when the toggle
  // changes, and keep the hover handlers in sync via the ref they read.
  useEffect(() => {
    showNodeLabelsRef.current = showNodeLabels;
    if (!cyInstanceRef.current) return;
    cyInstanceRef.current
      .nodes('[type="Entity"], [type="Chunk"]')
      .forEach((node) => {
        node.style("label", showNodeLabels ? node.data("label") : "");
      });
  }, [showNodeLabels]);


  const fitToView = () => {
    if (cyInstanceRef.current) {
      cyInstanceRef.current.fit(undefined, 50);
    }
  };

  const centerGraph = () => {
    if (cyInstanceRef.current) {
      cyInstanceRef.current.center();
    }
  };

  const resetZoom = () => {
    if (cyInstanceRef.current) {
      cyInstanceRef.current.zoom(1);
      cyInstanceRef.current.center();
    }
  };

  return (
    <div className="relative">
      {/* Graph Controls */}
      <div className="absolute top-4 right-4 z-10 flex flex-col space-y-2">
        <button
          onClick={fitToView}
          className="bg-background border border-border rounded-sm p-2 hover:border-ledger transition-colors"
          title="Fit to view"
        >
          <svg
            className="w-5 h-5 text-muted-foreground"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
            />
          </svg>
        </button>
        <button
          onClick={centerGraph}
          className="bg-background border border-border rounded-sm p-2 hover:border-ledger transition-colors"
          title="Center graph"
        >
          <svg
            className="w-5 h-5 text-muted-foreground"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"
            />
          </svg>
        </button>
        <button
          onClick={resetZoom}
          className="bg-background border border-border rounded-sm p-2 hover:border-ledger transition-colors"
          title="Reset zoom"
        >
          <svg
            className="w-5 h-5 text-muted-foreground"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM13 10H7"
            />
          </svg>
        </button>
      </div>

      {/* Loading Overlay */}
      {loading && (
        <div className="absolute inset-0 bg-background/75 flex items-center justify-center z-10">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-foreground mx-auto mb-2"></div>
            <p className="text-sm text-muted-foreground">Loading graph…</p>
          </div>
        </div>
      )}

      {/* Graph Container */}
      <div
        ref={cyRef}
        style={{
          height: `${height}px`,
          width: width ? `${width}px` : "100%",
        }}
        className="bg-secondary/30 rounded-sm border border-border"
      />

      {/* Legend — compact collapsible strip */}
      <div className="mt-3 border border-border rounded-sm bg-card">
        <button
          onClick={() => setLegendOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-2 text-sm font-semibold text-foreground hover:bg-accent"
        >
          <span className="flex items-center gap-3">
            <span className="flex gap-1.5 items-center">
              <span className="w-3 h-3 rounded-full bg-blue-500 inline-block" title="Document" />
              <span className="w-3 h-3 rounded-full bg-purple-500 inline-block" title="Entity" />
              <span className="w-3 h-3 rounded-full bg-pink-600 inline-block" title="Topic" />
              <span className="w-3 h-3 rounded-full bg-green-500 inline-block" title="Chunk" />
            </span>
            <span className="catalog-number">Legend</span>
          </span>
          <svg
            className={`w-4 h-4 text-muted-foreground transition-transform ${legendOpen ? "rotate-180" : ""}`}
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        {legendOpen && (
          <div className="px-4 pb-4 pt-1 border-t border-border">
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-foreground">
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-blue-500 inline-block" />Document</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-purple-500 inline-block" />Other entity</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-amber-500 inline-block" />Person</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-red-500 inline-block" />Organization</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-cyan-500 inline-block" />Location</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-pink-600 inline-block" />Topic</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-green-500 inline-block" />Chunk</div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-foreground mt-2 pt-2 border-t border-border">
              <div className="flex items-center gap-1.5"><span className="w-4 h-0.5 bg-slate-400 inline-block" />Structural (Contains / Mentions)</div>
              <div className="flex items-center gap-1.5"><span className="w-4 h-0.5 bg-indigo-500 inline-block" />Semantic (Co-occurs / Similar / Categorizes)</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
