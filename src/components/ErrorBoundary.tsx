import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Ocurrió un error inesperado.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0b090a] p-6 text-[#f6f4f4]">
          <div className="hero-crimson-panel w-full max-w-md rounded-2xl p-6">
            <div className="mb-4 flex items-center gap-3 text-[#ef233c]">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h2 className="text-lg font-bold text-[#f6f4f4]">Algo no salió como esperábamos</h2>
            </div>
            <p className="mb-5 text-sm leading-relaxed text-[#a69ea0]">
              La aplicación encontró un problema temporal. Puedes recargar la vista para continuar.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#dc1d2e] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#ef233c] whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
