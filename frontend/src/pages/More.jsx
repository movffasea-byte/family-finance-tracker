import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import Icon from '../icons.jsx';

const LINKS = [
  ['/transactions', 'transactions', 'Transactions', 'Everything that came in and went out'],
  ['/budgets', 'budgets', 'Budgets', 'Monthly limits by category'],
  ['/goals', 'goals', 'Goals', 'Savings goals and progress'],
  ['/members', 'members', 'Members', 'Who is in this household'],
  ['/alerts', 'bell', 'Alerts', 'Bills due, deposits and approvals'],
  ['/settings', 'settings', 'Settings', 'Currency, bank link, phone alerts'],
];

export default function More() {
  const { logout } = useAuth();
  return (
    <>
      <h1>More</h1>
      <ul className="rows">
        {LINKS.map(([to, icon, name, note]) => (
          <li key={to} className="row">
            <Link to={to} className="more-link">
              <span className="more-icon"><Icon name={icon} /></span>
              <span>{name}<span className="sub">{note}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" className="btn-quiet" onClick={logout}>Log out</button>
    </>
  );
}
