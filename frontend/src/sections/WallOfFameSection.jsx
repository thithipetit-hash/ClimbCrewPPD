import React, { useMemo, useState } from "react";
import { fullName } from "../lib/domain.js";
import { buildKudoRanking } from "../lib/kudo-ranking.js";
import { formatCprMonth, monthlyCprEntries } from "../lib/monthly-cpr.js";
import { FFME_ADULT_CATEGORIES } from "../../../shared/ffme-age-categories.js";
import { UNSPECIFIED_FFME_CATEGORY } from "../lib/wall-of-fame-filters.js";

export default function WallOfFameSection({
  wallOfFameCategories,
  kudoStats = [],
  kudoStatsError = "",
  monthlyCpr = null,
  monthlyCprMonth = "",
  setMonthlyCprMonth,
  monthlyCprError = "",
  monthlyCprLoading = false,
  getPassportStyle,
  getPassportDotStyle,
  normalizePassport,
  wallOfFameSexFilter,
  setWallOfFameSexFilter,
  wallOfFameAgeFilter,
  setWallOfFameAgeFilter,
}) {
  const [expandedCategories, setExpandedCategories] = useState({});
  const [kudoMetric, setKudoMetric] = useState("received");

  const eligibleParticipants = useMemo(() => {
    const byId = new Map();
    wallOfFameCategories.forEach((category) => {
      category.entries.forEach((entry) => {
        if (entry?.participant?.id == null) return;
        byId.set(String(entry.participant.id), entry.participant);
      });
    });
    return [...byId.values()];
  }, [wallOfFameCategories]);

  const kudoCategory = useMemo(() => ({
    title: "Champion des Kudos",
    entries: buildKudoRanking({
      participants: eligibleParticipants,
      stats: kudoStats,
      metric: kudoMetric,
    }),
    kudoMetric,
    error: kudoStatsError,
  }), [eligibleParticipants, kudoMetric, kudoStats, kudoStatsError]);

  const monthlyCprCategory = useMemo(() => ({
    title: "Progression CPR du mois",
    entries: monthlyCprEntries(monthlyCpr?.ranking, { sex: wallOfFameSexFilter, ageCategory: wallOfFameAgeFilter }),
    error: monthlyCprError,
    monthly: true,
  }), [monthlyCpr, monthlyCprError, wallOfFameSexFilter, wallOfFameAgeFilter]);

  const displayedCategories = useMemo(
    () => [...wallOfFameCategories, monthlyCprCategory, kudoCategory],
    [wallOfFameCategories, monthlyCprCategory, kudoCategory],
  );

  function toggleCategory(title) {
    setExpandedCategories((current) => ({
      ...current,
      [title]: !current[title],
    }));
  }

  return (
    <div className="card">
      <div className="card-header">
        <h2>Tableau d’honneur</h2>
        <div className="group">
          <select
            id="wall-of-fame-sex-filter"
            aria-label="Filtrer le Tableau d’honneur par sexe"
            value={wallOfFameSexFilter}
            onChange={(event) => setWallOfFameSexFilter(event.target.value)}
          >
            <option value="all">Tous</option>
            <option value="h">H</option>
            <option value="f">F</option>
          </select>
          <select
            id="wall-of-fame-age-filter"
            aria-label="Filtrer le Tableau d’honneur par catégorie FFME"
            value={wallOfFameAgeFilter}
            onChange={(event) => setWallOfFameAgeFilter(event.target.value)}
          >
            <option value="all">Toutes les catégories</option>
            {FFME_ADULT_CATEGORIES.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
            <option value={UNSPECIFIED_FFME_CATEGORY}>Non renseignée</option>
          </select>
        </div>
      </div>
      <div className="grid three" id="wall-of-fame-rankings">
        {displayedCategories.map((category) => {
          const canExpand = category.entries.length > 3;
          const isExpanded = Boolean(expandedCategories[category.title]);
          const visibleEntries = isExpanded ? category.entries : category.entries.slice(0, 3);
          const categoryId = `wall-of-fame-${category.title.toLowerCase().replace(/[^a-z0-9]+/gi, "-")}`;
          const isKudoCategory = category.title === "Champion des Kudos";

          return (
            <div className="subcard" key={category.title}>
              <div className="card-header wall-of-fame-category-header">
                <h3>
                  {canExpand ? (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={categoryId}
                      aria-label={`${isExpanded ? "Compacter" : "Étendre"} le classement ${category.title}`}
                      onClick={() => toggleCategory(category.title)}
                      style={{
                        all: "unset",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.3rem",
                        cursor: "pointer",
                        minHeight: "28px",
                        padding: "2px 6px",
                        lineHeight: 1.05,
                      }}
                    >
                      <span>{category.title}</span>
                      <span aria-hidden="true">{isExpanded ? "▴" : "▾"}</span>
                    </button>
                  ) : (
                    category.title
                  )}
                </h3>
                {category.monthly && monthlyCpr?.months?.length > 0 && (
                  <select aria-label="Mois du classement CPR" value={monthlyCprMonth || monthlyCpr.month} onChange={event => setMonthlyCprMonth(event.target.value)}>
                    {monthlyCpr.months.map(month => <option key={month} value={month}>{formatCprMonth(month)}</option>)}
                  </select>
                )}
                {isKudoCategory && (
                  <select
                    aria-label="Filtrer le champion des Kudos"
                    value={kudoMetric}
                    onChange={(event) => setKudoMetric(event.target.value)}
                  >
                    <option value="received">Reçus</option>
                    <option value="given">Donnés</option>
                  </select>
                )}
              </div>
              {category.monthly && <p className="small">{monthlyCpr?.status === "final" ? "Classement définitif" : monthlyCpr?.status === "pending" ? "Clôture en attente" : "Classement provisoire"} · variation du CPR brut depuis le début du mois. Badge pour la meilleure progression positive, attribué à la clôture.</p>}
              <div className="stack" id={categoryId}>
                {category.error ? (
                  <div className="muted-box" role="alert">{category.error}</div>
                ) : category.monthly && monthlyCprLoading ? (
                  <div className="muted-box" role="status">Chargement du classement CPR…</div>
                ) : visibleEntries.length === 0 ? (
                  <div className="muted-box">Pas encore de classement.</div>
                ) : (
                  visibleEntries.map((entry) => (
                    <div
                      className="participant-row passport-row"
                      key={entry.participant.id}
                      style={getPassportStyle(entry.participant)}
                      data-passport={normalizePassport(entry.participant.passport)}
                    >
                      <span className="participant-identity">
                        <span aria-hidden="true">
                          {entry.rank === 1
                            ? "🥇"
                            : entry.rank === 2
                              ? "🥈"
                              : entry.rank === 3
                                ? "🥉"
                                : `${entry.rank}.`}
                        </span>
                        <span className="passport-dot" style={getPassportDotStyle(entry.participant)} aria-hidden="true" />
                        <span className="participant-name">{fullName(entry.participant)}</span>
                      </span>
                      <span style={{ textAlign: "right" }}>
                        <strong style={{ color: "inherit" }}>{entry.displayValue}</strong>
                        {category.monthly && <small style={{ display: "block" }}>{entry.detail}</small>}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
