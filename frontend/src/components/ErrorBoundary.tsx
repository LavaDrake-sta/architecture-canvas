import { Component, type ErrorInfo, type ReactNode } from "react";
import { LuCopy, LuRotateCcw, LuTriangleAlert } from "react-icons/lu";
import { report } from "../debug";

// Catches a crash inside one part of the screen, so the rest keeps working
// and we see what broke (instead of a white page).
type Props = { name: string; children: ReactNode; compact?: boolean };
type State = { error: Error | null; stack: string };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, stack: "" };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = `${error.stack ?? ""}\n\nComponent stack:${info.componentStack ?? ""}`;
    this.setState({ stack });
    report({ kind: "crash", where: this.props.name, message: error.message, detail: stack });
  }

  render() {
    const { error, stack } = this.state;
    if (!error) return this.props.children;
    const text = `Crash in ${this.props.name}\n${error.message}\n\n${stack}`;
    return (
      <div className={`crash-box${this.props.compact ? " compact" : ""}`} dir="ltr">
        <div className="crash-title"><LuTriangleAlert size={16} /> Something broke in {this.props.name}</div>
        <div className="crash-msg">{error.message}</div>
        <details>
          <summary>Technical details</summary>
          <pre>{stack}</pre>
        </details>
        <div className="crash-actions">
          <button className="btn" onClick={() => this.setState({ error: null, stack: "" })}><LuRotateCcw size={12} /> Try again</button>
          <button className="btn light" onClick={() => navigator.clipboard?.writeText(text)}><LuCopy size={12} /> Copy details</button>
          <button className="btn light" onClick={() => location.reload()}>Reload page</button>
        </div>
      </div>
    );
  }
}
