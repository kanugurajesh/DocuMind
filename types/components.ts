import type {
  ChatMessage,
  Document,
  EntityNode,
  GraphData,
  SearchResult,
} from "./database";

// Document Components
export interface DocumentListProps {
  documents: Document[];
  onDocumentDelete: (docId: string) => Promise<void>;
  onDocumentReprocess: (docId: string) => Promise<void>;
}

export interface DocumentRowProps {
  document: Document;
  onDelete: (docId: string) => Promise<void>;
  onReprocess: (docId: string) => Promise<void>;
}

export interface DocumentUploadProps {
  onUploadComplete: (document: Document) => void;
  onUploadError: (error: string) => void;
  quiet?: boolean; // when adding files is not the main thing to do
  maxSizeKB?: number;
  acceptedTypes?: string[];
}

// Chat Components
export interface ChatInterfaceProps {
  // docIds limits the question to those documents
  onMessageSend: (message: string, docIds?: string[]) => void;
  onRetry: (messageId: string) => void;
  onClear: () => void;
  messages: ChatMessage[];
  documents: Document[] | null; // null until loaded
  onSamplesDone: () => void;
  loading?: boolean;
}

// A passage picked from an answer
export interface OpenSource {
  source: SearchResult;
  position: number; // the number it has in the answer, from 1
  messageId: string;
  claim: string; // what the answer says on its strength
}

export interface ChatMessageProps {
  message: ChatMessage;
  onSourceClick: (source: OpenSource) => void;
  openSource: OpenSource | null;
  onRetry?: (messageId: string) => void;
}

export interface ChatInputProps {
  onSend: (message: string) => void;
  onClear?: () => void;
  disabled?: boolean;
  placeholder?: string;
}

// Graph Components
export interface GraphVisualizationProps {
  graphData: GraphData;
  selectedId: string | null;
  onSelect: (nodeId: string | null) => void;
  showNodeLabels: boolean;
}

export interface GraphControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onLayout: (layoutName: string) => void;
  layouts: string[];
}

// Search Components
export interface SearchBarProps {
  onSearch: (query: string) => void;
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
}

export interface SearchResultsProps {
  results: any[];
  onResultClick?: (result: any) => void;
  loading?: boolean;
  noResultsMessage?: string;
}

// UI Components
export interface LoadingSpinnerProps {
  size?: "sm" | "md" | "lg";
  text?: string;
}

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmText?: string;
  cancelText?: string;
}

// Layout Components
export interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export interface DashboardLayoutProps {
  children: React.ReactNode;
  sidebar?: React.ReactNode;
}

// Entity Components
export interface EntityBadgeProps {
  entity: EntityNode;
  onClick?: (entity: EntityNode) => void;
  size?: "sm" | "md" | "lg";
}

export interface EntityListProps {
  entities: EntityNode[];
  onEntityClick?: (entity: EntityNode) => void;
  groupBy?: "category" | "document";
}
