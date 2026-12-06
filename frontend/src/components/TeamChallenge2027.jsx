import React from "react";
import { apiFetch } from "../lib/api.js";
import { fullName } from "../lib/domain.js";

const kilometres = new Intl.NumberFormat("fr-FR", {
  style: "unit", unit: "kilometer", minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function formatDistance(metres) {
  return kilometres.format(metres / 1000);
}

export function TeamChallengeProfile({ participantId }) {
  const [team, setTeam] = React.useState(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    apiFetch(`/team-challenge-2027/members/${encodeURIComponent(participantId)}`)
      .then(({ name }) => { if (!cancelled) setTeam(name); })
      .catch(() => { if (!cancelled) setError("Équipe indisponible."); });
    return () => { cancelled = true; };
  }, [participantId]);

  if (error) return <span className="small" role="status">{error}</span>;
  return team && <span className="pill">Équipe 2027 · {team}</span>;
}

export default function TeamChallenge2027() {
  const [ranking, setRanking] = React.useState(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    apiFetch("/team-challenge-2027")
      .then((data) => { if (!cancelled) setRanking(data); })
      .catch(() => { if (!cancelled) setError("Classement du challenge indisponible."); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="card">
      <div className="card-header"><h2>Les kilomètres verticaux 2027</h2></div>
      <p className="small">Du 1er janvier au 31 décembre 2027. Chaque voie terminée et saisie vaut 10 m, y compris les répétitions.</p>
      {error && <p role="status">{error}</p>}
      {!ranking && !error && <p role="status">Chargement du classement…</p>}
      {ranking?.teams.map((team) => (
        <details key={team.id} className="subcard">
          <summary><strong>{team.name} · {formatDistance(team.metres)}</strong> · {team.memberCount} membres</summary>
          {team.members.length ? (
            <ul>
              {team.members.map((member) => (
                <li key={member.id}>{fullName(member)} · {formatDistance(member.metres)}</li>
              ))}
            </ul>
          ) : <p className="small">Aucune contribution nominative à afficher.</p>}
        </details>
      ))}
    </section>
  );
}
