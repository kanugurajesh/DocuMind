"use client";

import cytoscape, { type Core, type StylesheetJson } from "cytoscape";
import coseBilkent from "cytoscape-cose-bilkent";
import { Maximize, Minus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  edgeLabel,
  NODE_KINDS,
  type NodeKind,
  nodeKind,
  nodeName,
} from "@/lib/graph-display";
import { gsap, prefersStill } from "@/lib/motion";
import type { GraphVisualizationProps } from "@/types";

cytoscape.use(coseBilkent);

const padding = () => (window.innerWidth < 640 ? 20 : 56);

export function GraphVisualization({
  graphData,
  selectedId,
  onSelect,
  showNodeLabels,
}: GraphVisualizationProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);

  // Read through a ref, so that a new handler doesn't run the layout again
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Cytoscape throws on an edge to a missing node and on a repeated id,
    // which would blank the whole graph
    const nodeIds = new Set(graphData.nodes.map(({ id }) => id));
    const edges = new Map(
      graphData.edges
        .filter((e) => nodeIds.has(e.startNodeId) && nodeIds.has(e.endNodeId))
        .map((e) => [`${e.startNodeId}-${e.endNodeId}-${e.type}`, e]),
    );
    const degree = new Map<string, number>();
    for (const { startNodeId, endNodeId } of edges.values()) {
      degree.set(startNodeId, (degree.get(startNodeId) ?? 0) + 1);
      degree.set(endNodeId, (degree.get(endNodeId) ?? 0) + 1);
    }

    const cy = cytoscape({
      container,
      minZoom: 0.15,
      maxZoom: 3,
      elements: [
        ...graphData.nodes.map((node) => ({
          data: {
            id: node.id,
            kind: nodeKind(node),
            label: nodeName(node),
            degree: degree.get(node.id) ?? 1,
          },
        })),
        ...[...edges].map(([id, edge]) => ({
          data: {
            id,
            source: edge.startNodeId,
            target: edge.endNodeId,
            label: edgeLabel(edge),
            structural: ["CONTAINS", "MENTIONS"].includes(edge.type) ? 1 : 0,
          },
        })),
      ],
      style: stylesheet(container),
      layout: {
        name: "cose-bilkent",
        animate: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? false
          : "end",
        animationDuration: 900,
        animationEasing: "ease-out-cubic",
        fit: true,
        padding: padding(),
        nodeDimensionsIncludeLabels: true,
        idealEdgeLength: 120,
        edgeElasticity: 0.3,
        gravity: 0.4,
        numIter: 4000,
        tile: false,
        randomize: false,
        nodeRepulsion: 8000,
      } as cytoscape.LayoutOptions,
    });

    cy.on("tap", (event) => {
      if (event.target === cy) onSelectRef.current(null);
    });
    cy.on("tap", "node", (event) => onSelectRef.current(event.target.id()));

    // Cytoscape has no ":hover", so hovering sets a class
    cy.on("mouseover", "node, edge", (event) => {
      event.target.addClass("hover");
      container.style.cursor = event.target.isNode() ? "pointer" : "";
    });
    cy.on("mouseout", "node, edge", (event) => {
      event.target.removeClass("hover");
      container.style.cursor = "";
    });
    cy.on("resize", () => {
      cy.fit(undefined, padding());
    });

    cyRef.current = cy;
    return () => {
      cyRef.current = null;
      cy.destroy();
    };
  }, [graphData]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new data makes a new graph
  useEffect(() => {
    cyRef.current?.nodes().toggleClass("named", showNodeLabels);
  }, [showNodeLabels, graphData]);

  // Bring out the selected node and what it is linked to
  // biome-ignore lint/correctness/useExhaustiveDependencies: new data makes a new graph
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.batch(() => {
      cy.elements().removeClass("faded chosen near");
      if (!selectedId) return;
      const node = cy.getElementById(selectedId);
      if (node.empty()) return;
      const near = node.closedNeighborhood();
      cy.elements().not(near).addClass("faded");
      near.addClass("near");
      node.addClass("chosen");
    });

    // Dashes run along the links of the chosen node
    if (!selectedId || prefersStill()) return;
    const run = () => {
      cy.edges(".near").style("line-dash-offset", -gsap.ticker.time * 26);
    };
    gsap.ticker.add(run);
    return () => {
      gsap.ticker.remove(run);
      if (!cy.destroyed()) cy.edges().removeStyle("line-dash-offset");
    };
  }, [selectedId, graphData]);

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.stop().animate({
      zoom: {
        level: cy.zoom() * factor,
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      },
      duration: prefersStill() ? 0 : 260,
      easing: "ease-out-cubic",
    });
  };

  return (
    <>
      {/* Cytoscape makes its container "relative", so another one places it */}
      <div className="absolute inset-0">
        <div
          ref={containerRef}
          role="img"
          aria-label={`Graph of ${graphData.nodes.length} documents and names, joined by ${graphData.edges.length} links`}
          className="size-full"
        />
      </div>
      <div className="page absolute bottom-4 right-4 flex flex-col p-1 max-sm:hidden">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => zoomBy(1.3)}
          aria-label="Zoom in"
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => zoomBy(1 / 1.3)}
          aria-label="Zoom out"
        >
          <Minus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            const cy = cyRef.current;
            cy?.stop().animate({
              fit: { eles: cy.elements(), padding: padding() },
              duration: prefersStill() ? 0 : 420,
              easing: "ease-in-out-cubic",
            });
          }}
          aria-label="Show everything"
        >
          <Maximize />
        </Button>
      </div>
    </>
  );
}

// Cytoscape draws on a canvas and can't read CSS variables by itself
function stylesheet(container: HTMLElement): StylesheetJson {
  const css = getComputedStyle(container);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const ink = color("--color-foreground");
  const desk = color("--color-background");
  const link = color("--color-primary");

  return [
    {
      selector: "node",
      style: {
        width: "mapData(degree, 1, 12, 26, 58)",
        height: "mapData(degree, 1, 12, 26, 58)",
        "border-width": 1.5,
        "border-color": ink,
        "font-family": css.fontFamily,
        "font-size": 13,
        "font-weight": 600,
        color: ink,
        "text-valign": "bottom",
        "text-margin-y": 5,
        "text-outline-width": 3,
        "text-outline-color": desk,
        "text-wrap": "ellipsis",
        "text-max-width": "260px",
        "min-zoomed-font-size": 6,
        "transition-property": "opacity",
        "transition-duration": 180,
      },
    },
    ...(Object.keys(NODE_KINDS) as NodeKind[]).map((kind) => ({
      selector: `node[kind="${kind}"]`,
      style: { "background-color": color(NODE_KINDS[kind].color) },
    })),
    {
      selector: 'node[kind="document"]',
      style: {
        shape: "round-rectangle",
        width: 40,
        height: 50,
        "border-width": 2,
        "font-size": 15,
        "font-weight": 700,
      },
    },
    {
      selector: 'node[kind="passage"]',
      style: { shape: "round-rectangle", width: 18, height: 22 },
    },
    {
      selector:
        'node.named, node.hover, node.near, node[kind="document"], node[kind="topic"]',
      style: { label: "data(label)" },
    },
    { selector: "node.chosen", style: { "border-width": 5 } },
    {
      selector: "edge",
      style: {
        width: 2.5,
        "line-color": link,
        "curve-style": "bezier",
        opacity: 0.7,
        "font-family": css.fontFamily,
        "font-size": 13,
        "font-weight": 600,
        color: ink,
        "text-outline-width": 3,
        "text-outline-color": desk,
        "transition-property": "opacity",
        "transition-duration": 180,
      },
    },
    {
      selector: "edge[structural = 1]",
      style: { width: 1.5, "line-color": color("--color-input"), opacity: 1 },
    },
    {
      selector: "edge.near",
      style: {
        width: 2.5,
        "line-color": ink,
        "line-style": "dashed",
        "line-dash-pattern": [9, 6],
        opacity: 1,
      },
    },
    {
      selector: "edge.hover",
      style: {
        width: 4,
        "line-color": link,
        opacity: 1,
        label: "data(label)",
        "z-index": 10,
      },
    },
    { selector: ".faded", style: { opacity: 0.14 } },
  ] as StylesheetJson;
}
