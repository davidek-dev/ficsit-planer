import { Link } from 'react-router';
import { Empty } from '../components/ui';

export function NotFound() {
  return (
    <div className="page">
      <div className="card">
        <Empty title="Diese Seite gibt es nicht" action={<Link to="/" className="btn primary">Zur Übersicht</Link>}>
          Vielleicht ist der Link veraltet.
        </Empty>
      </div>
    </div>
  );
}
