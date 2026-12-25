import { type NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getUserGraphData } from "@/lib/db/neo4j";
import { buildGraphView } from "@/lib/graph-view";
import { logError } from "@/lib/log";
import type { GraphApiResponse } from "@/types";

// The most the page can ask for; more is slow to load and to draw
const MAX_NODES = 500;

// GET /api/graph - Get user's graph data
export async function GET(request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const docIdsParam = searchParams.get("docIds");
    const entityTypesParam = searchParams.get("entityTypes");
    const maxNodesParam = searchParams.get("maxNodes");

    // Parse query parameters
    const docIds = docIdsParam
      ? docIdsParam.split(",").filter(Boolean)
      : undefined;
    const entityTypes = entityTypesParam
      ? entityTypesParam.split(",").filter(Boolean)
      : [];
    const options = {
      entityTypes,
      maxNodes: Math.min(
        Math.max(Math.trunc(Number(maxNodesParam)) || MAX_NODES, 1),
        MAX_NODES,
      ),
      includeChunks: searchParams.get("includeChunks") === "true",
    };

    // Get graph data from Neo4j
    const graphData = await getUserGraphData(userId, docIds, options);

    const response: GraphApiResponse = {
      success: true,
      data: buildGraphView(graphData, options),
    };

    return NextResponse.json(response);
  } catch (error) {
    logError("Graph API error", error);

    const errorResponse: GraphApiResponse = {
      success: false,
      error: "Failed to load the graph. Please try again.",
    };

    return NextResponse.json(errorResponse, { status: 500 });
  }
}

// POST /api/graph - Search graph (future implementation)
export async function POST(_request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // TODO: Implement graph search functionality
    // This could allow searching for specific entities or relationships

    return NextResponse.json(
      {
        success: false,
        error: "Graph search not yet implemented",
      },
      { status: 501 },
    );
  } catch (error) {
    logError("Graph search error", error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
