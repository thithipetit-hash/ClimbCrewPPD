import React from "react";
import TeamChallenge2027 from "../components/TeamChallenge2027.jsx";
import WallOfFameSection from "../sections/WallOfFameSection.jsx";
import { USE_API, apiFetch } from "../lib/api.js";

export default function WallOfFame({
  wallOfFameCategories,
  getPassportStyle,
  getPassportDotStyle,
  normalizePassport,
  wallOfFameSexFilter,
  setWallOfFameSexFilter,
  wallOfFameAgeFilter,
  setWallOfFameAgeFilter,
}) {
  const [kudoStats, setKudoStats] = React.useState([]);
  const [kudoStatsError, setKudoStatsError] = React.useState("");
  const [monthlyCpr, setMonthlyCpr] = React.useState(null);
  const [monthlyCprMonth, setMonthlyCprMonth] = React.useState("");
  const [monthlyCprError, setMonthlyCprError] = React.useState("");

  React.useEffect(() => {
    if (!USE_API) return undefined;
    let mounted = true;
    apiFetch("/realisations/kudos/stats")
      .then((stats) => {
        if (!mounted) return;
        setKudoStats(Array.isArray(stats) ? stats : []);
        setKudoStatsError("");
      })
      .catch((error) => {
        if (!mounted) return;
        setKudoStats([]);
        setKudoStatsError(String(error.message || error));
      });
    return () => {
      mounted = false;
    };
  }, []);

  React.useEffect(() => {
    if (!USE_API) return undefined;
    let mounted = true;
    setMonthlyCpr(null);
    setMonthlyCprError("");
    apiFetch("/monthly-cpr/ranking" + (monthlyCprMonth ? "?month=" + encodeURIComponent(monthlyCprMonth) : ""))
      .then(data => { if (mounted) setMonthlyCpr(data); })
      .catch(error => { if (mounted) setMonthlyCprError(String(error.message || error)); });
    return () => { mounted = false; };
  }, [monthlyCprMonth]);

  return (
    <>
      {USE_API && <TeamChallenge2027 />}
      <WallOfFameSection
        wallOfFameCategories={wallOfFameCategories}
        kudoStats={kudoStats}
        monthlyCpr={monthlyCpr}
        monthlyCprMonth={monthlyCprMonth}
        setMonthlyCprMonth={setMonthlyCprMonth}
        monthlyCprError={monthlyCprError}
        monthlyCprLoading={USE_API && !monthlyCpr && !monthlyCprError}
        kudoStatsError={kudoStatsError}
        getPassportStyle={getPassportStyle}
        getPassportDotStyle={getPassportDotStyle}
        normalizePassport={normalizePassport}
        wallOfFameSexFilter={wallOfFameSexFilter}
        setWallOfFameSexFilter={setWallOfFameSexFilter}
        wallOfFameAgeFilter={wallOfFameAgeFilter}
        setWallOfFameAgeFilter={setWallOfFameAgeFilter}
      />
    </>
  );
}
