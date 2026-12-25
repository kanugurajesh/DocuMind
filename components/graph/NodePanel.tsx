import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  edgeLabel,
  type GraphNode,
  NODE_KINDS,
  nodeKind,
  nodeName,
} from "@/lib/graph-display";
import { cn } from "@/lib/utils";
import type { GraphData } from "@/types";

export function KindSwatch({ node }: { node: GraphNode }) {
  const kind = nodeKind(node);
  return <Swatch kind={kind} />;
}

export function Swatch({ kind }: { kind: keyof typeof NODE_KINDS }) {
  const page = kind === "document" || kind === "passage";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block shrink-0 border-[1.5px] border-foreground",
        page ? "h-4 w-3 rounded-[2px]" : "size-3.5 rounded-full",
      )}
      style={{ background: `var(${NODE_KINDS[kind].color})` }}
    />
  );
}

interface NodePanelProps {
  node: GraphNode;
  graphData: GraphData;
  onSelect: (nodeId: string | null) => void;
}

export function NodePanel({ node, graphData, onSelect }: NodePanelProps) {
  const byId = new Map(graphData.nodes.map((other) => [other.id, other]));
  const links = new Map<string, { other: GraphNode; labels: Set<string> }>();
  for (const edge of graphData.edges) {
    if (edge.startNodeId !== node.id && edge.endNodeId !== node.id) continue;
    const other = byId.get(
      edge.startNodeId === node.id ? edge.endNodeId : edge.startNodeId,
    );
    if (!other || other === node) continue;
    const link = links.get(other.id) ?? { other, labels: new Set<string>() };
    // That a document mentions a name goes without saying
    if (edge.type !== "MENTIONS" && edge.type !== "CONTAINS") {
      link.labels.add(edgeLabel(edge));
    }
    links.set(other.id, link);
  }

  return (
    <section
      key={node.id}
      aria-label="Selected"
      className="page enter flex min-h-0 flex-col shadow-lifted"
    >
      <div className="flex items-start gap-3 p-5 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-xl font-bold leading-snug">
            {nodeName(node)}
          </h2>
          <p className="mt-1 flex items-center gap-2 text-muted-foreground">
            <KindSwatch node={node} />
            {NODE_KINDS[nodeKind(node)].label}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onSelect(null)}
          aria-label="Close"
          className="-mr-2 -mt-2"
        >
          <X />
        </Button>
      </div>

      <div className="min-h-0 overflow-y-auto px-2 pb-3">
        {node.type === "Topic" && node.description && (
          <p className="px-3 pb-3">{node.description}</p>
        )}
        {node.type === "Chunk" && node.text && (
          <blockquote className="line-clamp-[12] px-3 pb-3 font-serif leading-relaxed">
            {node.text}
          </blockquote>
        )}
        <h3 className="px-3 pb-1 font-bold tracking-normal">
          {links.size === 0 ? "No links shown" : "Linked to"}
        </h3>
        <ul>
          {[...links.values()].map(({ other, labels }) => (
            <li key={other.id}>
              <button
                type="button"
                onClick={() => onSelect(other.id)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-accent"
              >
                <KindSwatch node={other} />
                <span className="min-w-0">
                  <span className="block break-words font-medium">
                    {nodeName(other)}
                  </span>
                  {labels.size > 0 && (
                    <span className="block text-sm text-muted-foreground">
                      {[...labels].join(", ")}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
