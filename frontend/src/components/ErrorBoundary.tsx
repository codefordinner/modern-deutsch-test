import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

/** Prevents render errors and failed lazy imports from blanking the whole app. */
export class ErrorBoundary extends React.Component<React.PropsWithChildren<{ inline?: boolean }>, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('Ошибка интерфейса:', error);
  }

  private reload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const Container = this.props.inline ? 'div' : 'main';
      const Heading = this.props.inline ? 'h3' : 'h1';
      return (
        <Container className="centered-message" role="alert">
          <Heading>{this.props.inline ? 'Не удалось открыть раздел' : 'Не удалось показать страницу'}</Heading>
          <p>Проверьте соединение и обновите страницу.</p>
          <button className="btn-primary" type="button" onClick={this.reload}>Повторить загрузку</button>
        </Container>
      );
    }
    return this.props.children;
  }
}
