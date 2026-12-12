import { Component, type ErrorInfo, type ReactNode } from "react";
import { BrandLogo } from "@/components/ailem/BrandLogo";
import { Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string | null;
}

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useT();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center">
      <div className="max-w-sm rounded-[28px] bg-surface p-6 shadow-float">
        <BrandLogo size={44} className="mx-auto" />
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          {t("acct.error.generic")}
        </p>
        <Button className="mt-6 w-full" onClick={onRetry}>
          {t("acct.retry")}
        </Button>
      </div>
    </div>
  );
}

export class FirebaseErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    errorMessage: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || null,
    };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("FirebaseErrorBoundary caught:", error.message, errorInfo.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  public override render() {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={this.handleReset} />;
    }
    return this.props.children;
  }
}
