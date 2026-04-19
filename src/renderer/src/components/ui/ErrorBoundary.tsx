import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { getLogger } from "../../lib/logger";

const logger = getLogger("ui.error-boundary");

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    logger.error({ err: error.message, stack: error.stack, componentStack: errorInfo.componentStack }, "render error caught");
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="flex-1 flex items-center justify-center min-h-0 p-8">
          <div className="flex flex-col items-center gap-4 max-w-md text-center">
            <div className="w-14 h-14 rounded-full bg-red-500/10 flex items-center justify-center">
              <span className="text-2xl">⚠️</span>
            </div>
            <h3 className="text-base font-medium text-(--on-surface)">
              页面渲染出错
            </h3>
            <p className="text-sm text-(--on-surface-variant) leading-relaxed">
              {this.state.error?.message || "发生了未知错误"}
            </p>
            <button
              onClick={this.handleReset}
              className="mt-2 px-4 py-2 rounded-lg bg-(--hover-bg-strong) text-(--on-surface) text-sm font-medium hover:bg-(--hover-bg) transition-colors inline-flex items-center gap-2"
            >
              <RotateCw size={14} />
              重新加载
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
