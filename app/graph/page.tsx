"use client";

import axios from "axios";
import { RefreshCw, SlidersHorizontal, Sparkles, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Reading, ReadingPage } from "@/components/brand/reading";
import { NodePanel, Swatch } from "@/components/graph/NodePanel";
import { AppLayout } from "@/components/layout/app-layout";
import { SignInRequired } from "@/components/layout/sign-in-required";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthUser } from "@/lib/auth/client";
import {
  NODE_KINDS,
  type NodeKind,
  nodeKind,
  withoutMesh,
} from "@/lib/graph-display";
import { showToast } from "@/lib/toast";
import type { GraphData } from "@/types";

// Cytoscape needs a browser, and only this page needs Cytoscape
const GraphVisualization = dynamic(
  () =>
    import("@/components/graph/GraphVisualization").then(
      (module) => module.GraphVisualization,
    ),
  { ssr: false },
);

const ENTITY_TYPES = [
  { value: "PERSON", label: "People" },
  { value: "ORGANIZATION", label: "Organizations" },
  { value: "LOCATION", label: "Places" },
  { value: "DATE", label: "Dates" },
  { value: "MONEY", label: "Money" },
  { value: "OTHER", label: "Other names" },
];

const TOOLS = [
  {
    path: "/api/graph/cluster",
    label: "Link names that mean the same",
    working: "Comparing names…",
    done: "Names compared",
    failed: "The names couldn't be compared. Try again.",
  },
  {
    path: "/api/graph/similarity",
    label: "Link similar documents",
    working: "Comparing documents…",
    done: "Documents compared",
    failed: "The documents couldn't be compared. Try again.",
  },
  {
    path: "/api/graph/topics",
    label: "Find topics",
    working: "Finding topics…",
    done: "Topics added to the graph",
    failed: "Topics couldn't be found. Try again.",
  },
];

const errorMessage = (error: unknown, fallback: string): string =>
  (axios.isAxiosError(error) && error.response?.data?.error) || fallback;

export default function GraphPage() {
  const { user, isLoaded } = useAuthUser();
  const userId = user?.id;
  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState({
    entityTypes: [] as string[],
    maxNodes: 50,
    showNodeLabels: true,
    showChunks: false,
    showCooccurrence: false,
  });
  const { entityTypes, maxNodes, showChunks, showCooccurrence } = filters;

  const fetchGraphData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ maxNodes: String(maxNodes) });
      if (entityTypes.length > 0) {
        params.append("entityTypes", entityTypes.join(","));
      }
      if (showChunks) params.append("includeChunks", "true");

      const { data } = await axios.get(`/api/graph?${params}`);
      if (!data.success) throw new Error(data.error);
      setGraphData(data.data);
      setError(null);
    } catch (error) {
      console.error("Error fetching graph data:", error);
      setError(errorMessage(error, "The graph couldn't be loaded. Try again."));
    } finally {
      setLoading(false);
    }
  }, [entityTypes, maxNodes, showChunks]);

  useEffect(() => {
    if (userId) fetchGraphData();
  }, [userId, fetchGraphData]);

  const runTool = async ({
    path,
    working,
    done,
    failed,
  }: (typeof TOOLS)[0]) => {
    setLoading(true);
    showToast.loading(working);
    try {
      const { data } = await axios.post(path);
      if (!data.success) throw new Error(data.error);
      showToast.dismiss();
      showToast.success(done);
      await fetchGraphData();
    } catch (error) {
      console.error("Graph tool failed:", error);
      showToast.dismiss();
      setError(errorMessage(error, failed));
    } finally {
      setLoading(false);
    }
  };

  const shown = useMemo(
    () =>
      graphData && {
        ...graphData,
        edges: withoutMesh(graphData.edges, showCooccurrence ? 3 : 0),
      },
    [graphData, showCooccurrence],
  );

  const select = useCallback((nodeId: string | null) => {
    setSelectedId(nodeId);
    if (nodeId) setFiltersOpen(false);
  }, []);

  const update = (change: Partial<typeof filters>) =>
    setFilters((previous) => ({ ...previous, ...change }));

  if (!isLoaded) {
    return (
      <AppLayout>
        <ReadingPage label="Getting ready…" />
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout>
        <SignInRequired reason="Sign in to see how your documents connect." />
      </AppLayout>
    );
  }

  const selected = shown?.nodes.find(({ id }) => id === selectedId);
  const isEmpty = !shown || shown.nodes.length === 0;
  const kinds = new Set(shown?.nodes.map(nodeKind));
  const documents =
    shown?.nodes.filter(({ type }) => type === "Document").length ?? 0;
  const allDocuments = shown?.documentCount ?? documents;

  return (
    <AppLayout>
      <div className="relative h-[calc(100dvh-4rem)] min-h-[28rem] overflow-hidden">
        <h1 className="sr-only">Graph</h1>

        {!isEmpty && (
          <GraphVisualization
            graphData={shown}
            selectedId={selectedId}
            onSelect={select}
            showNodeLabels={filters.showNodeLabels}
          />
        )}

        {isEmpty && loading && (
          <div className="flex h-full items-center justify-center">
            <Reading label="Drawing your graph…" />
          </div>
        )}

        {isEmpty && !loading && !error && (
          <div className="enter flex h-full items-center justify-center px-4">
            {entityTypes.length > 0 ? (
              <p className="text-lg text-muted-foreground">
                Nothing matches these filters.
              </p>
            ) : (
              <div className="max-w-md text-center">
                <h2 className="mb-3 text-3xl font-bold">Nothing to draw yet</h2>
                <p className="mb-6 text-lg text-muted-foreground">
                  Add a document, and the people, places and organizations in it
                  will appear here.
                </p>
                <Button asChild>
                  <Link href="/dashboard">Add a document</Link>
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Over the graph, which stays usable around it */}
        <div className="pointer-events-none absolute inset-4 flex flex-col items-start gap-3 *:pointer-events-auto sm:right-auto sm:w-80">
          <div className="page flex p-1">
            <Button
              variant="ghost"
              aria-expanded={filtersOpen}
              onClick={() => {
                setFiltersOpen(!filtersOpen);
                setSelectedId(null);
              }}
            >
              <SlidersHorizontal />
              Filter
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" disabled={loading || isEmpty}>
                  <Sparkles />
                  Find links
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {TOOLS.map((tool) => (
                  <DropdownMenuItem
                    key={tool.path}
                    onClick={() => runTool(tool)}
                  >
                    {tool.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              onClick={fetchGraphData}
              disabled={loading}
              aria-label="Refresh"
            >
              <RefreshCw />
            </Button>
          </div>

          {error && (
            <div className="w-full">
              <Alert message={error} onDismiss={() => setError(null)} />
            </div>
          )}
          {!isEmpty && loading && (
            <div className="page enter px-4 py-2.5">
              <Reading label="Updating…" />
            </div>
          )}

          {filtersOpen && (
            <section
              aria-label="Filter"
              className="page enter min-h-0 w-full overflow-y-auto p-5 shadow-lifted"
            >
              <div className="mb-3 flex items-start justify-between">
                <h2 className="text-xl font-bold">Filter</h2>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setFiltersOpen(false)}
                  aria-label="Close"
                  className="-mr-2 -mt-2"
                >
                  <X />
                </Button>
              </div>

              <fieldset className="mb-5">
                <legend className="mb-1 font-bold">Show only</legend>
                {ENTITY_TYPES.map(({ value, label }) => (
                  <Check
                    key={value}
                    checked={entityTypes.includes(value)}
                    onChange={(checked) =>
                      update({
                        entityTypes: checked
                          ? [...entityTypes, value]
                          : entityTypes.filter((type) => type !== value),
                      })
                    }
                  >
                    {label}
                  </Check>
                ))}
              </fieldset>

              <fieldset className="mb-5">
                <legend className="mb-1 font-bold">Also show</legend>
                <Check
                  checked={filters.showNodeLabels}
                  onChange={(showNodeLabels) => update({ showNodeLabels })}
                >
                  All names
                </Check>
                <Check
                  checked={showChunks}
                  onChange={(showChunks) => update({ showChunks })}
                >
                  Passages
                </Check>
                <Check
                  checked={showCooccurrence}
                  onChange={(showCooccurrence) => update({ showCooccurrence })}
                >
                  Names mentioned together
                </Check>
              </fieldset>

              <label htmlFor="max-nodes" className="mb-1.5 block font-bold">
                At most
              </label>
              <select
                id="max-nodes"
                value={maxNodes}
                onChange={(event) =>
                  update({ maxNodes: Number(event.target.value) })
                }
                className="field"
              >
                {[50, 100, 200, 500].map((count) => (
                  <option key={count} value={count}>
                    {count} items
                  </option>
                ))}
              </select>
            </section>
          )}

          {selected && shown && (
            <div className="flex min-h-0 w-full flex-col max-sm:mt-auto max-sm:max-h-[55%]">
              <NodePanel node={selected} graphData={shown} onSelect={select} />
            </div>
          )}
        </div>

        {!isEmpty && (
          <div
            className={
              selected || filtersOpen
                ? "hidden"
                : "pointer-events-none absolute bottom-4 left-4 right-4 sm:right-24"
            }
          >
            <p className="mb-2 text-muted-foreground">
              {documents < allDocuments
                ? `${documents} of ${allDocuments} documents`
                : `${documents} ${documents === 1 ? "document" : "documents"}`}
              , {shown.nodes.length - documents} names and topics
            </p>
            <ul className="flex flex-wrap gap-x-5 gap-y-1.5 font-medium">
              {(Object.keys(NODE_KINDS) as NodeKind[])
                .filter((kind) => kinds.has(kind))
                .map((kind) => (
                  <li key={kind} className="flex items-center gap-2">
                    <Swatch kind={kind} />
                    {NODE_KINDS[kind].label}
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

interface CheckProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}

function Check({ checked, onChange, children }: CheckProps) {
  return (
    <label className="-mx-2 flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 accent-primary"
      />
      {children}
    </label>
  );
}
