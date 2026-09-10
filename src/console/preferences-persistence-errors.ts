import { PetPreferencesPersistenceError } from '../state/pet-preferences';

export function mountPreferencesPersistenceErrorHandlers(onFailure: () => void): () => void {
  const handleError = (event: ErrorEvent): void => {
    if (!(event.error instanceof PetPreferencesPersistenceError)) return;
    event.preventDefault();
    onFailure();
  };
  const handleRejection = (event: PromiseRejectionEvent): void => {
    if (!(event.reason instanceof PetPreferencesPersistenceError)) return;
    event.preventDefault();
    onFailure();
  };

  window.addEventListener('error', handleError);
  window.addEventListener('unhandledrejection', handleRejection);
  return () => {
    window.removeEventListener('error', handleError);
    window.removeEventListener('unhandledrejection', handleRejection);
  };
}
