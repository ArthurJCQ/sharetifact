import { Spinner } from "../ui";

export function PageLoading() {
  return (
    <div className="page-loading">
      <Spinner size="L">Chargement en cours</Spinner>
    </div>
  );
}
