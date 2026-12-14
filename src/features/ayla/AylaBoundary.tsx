import { Component, type ReactNode } from "react";
import { Button } from "@/components/ailem/primitives";

// An unexpected rendering error must stay inside the assistant panel.
export class AylaBoundary extends Component<
  { children: ReactNode; message: string; retry: string },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6">
        <p role="alert" className="text-center text-sm text-ink">
          {this.props.message}
        </p>
        <Button variant="soft" onClick={() => this.setState({ failed: false })}>
          {this.props.retry}
        </Button>
      </div>
    );
  }
}
