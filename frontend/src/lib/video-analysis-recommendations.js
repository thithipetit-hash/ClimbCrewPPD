import { hasMotionCoverage } from "./video-analysis-observations.js";

function pushRecommendation(recommendations, code, severity, title, detail) {
  recommendations.push({ code, severity, title, detail });
}

export function buildRecommendations(metrics, rules) {
  const recommendations = [];
  const analyzedSeconds = Math.max(metrics.analyzedSeconds, 1);
  const bentLeftRatio = metrics.bentArmSeconds.left / analyzedSeconds;
  const bentRightRatio = metrics.bentArmSeconds.right / analyzedSeconds;

  if (hasMotionCoverage(metrics, "pauseSeconds") && metrics.longPauses.length) {
    pushRecommendation(
      recommendations,
      "long-pauses",
      "warning",
      "Anticipation / fluidité",
      `${metrics.longPauses.length} immobilisation${metrics.longPauses.length > 1 ? "s" : ""} de plus de ${rules.longPauseMinSeconds} s détectée${metrics.longPauses.length > 1 ? "s" : ""}.`,
    );
  } else if (hasMotionCoverage(metrics, "pauseSeconds") && metrics.pauses.length) {
    pushRecommendation(
      recommendations,
      "pauses",
      "info",
      "Rythme",
      `${metrics.pauses.length} pause${metrics.pauses.length > 1 ? "s" : ""} technique${metrics.pauses.length > 1 ? "s" : ""} détectée${metrics.pauses.length > 1 ? "s" : ""}.`,
    );
  }

  if (Math.max(bentLeftRatio, bentRightRatio) >= 0.18) {
    const side = bentLeftRatio > bentRightRatio ? "gauche" : "droit";
    pushRecommendation(
      recommendations,
      "bent-arm",
      "warning",
      "Économie des bras",
      `Le bras ${side} reste fléchi une part importante du temps analysé. Vérifier si des positions bras plus tendus sont possibles.`,
    );
  }

  if (metrics.armAsymmetryRatio >= rules.armAsymmetryRatio) {
    pushRecommendation(
      recommendations,
      "arm-asymmetry",
      "info",
      "Symétrie",
      `Différence notable d’utilisation bras gauche / bras droit (${Math.round(metrics.armAsymmetryRatio * 100)} %). À interpréter selon la voie.`,
    );
  }

  if (hasMotionCoverage(metrics, "feetSeconds") && metrics.footAdjustments.total >= 5) {
    const side = metrics.footAdjustments.left > metrics.footAdjustments.right ? "gauche" : "droit";
    pushRecommendation(
      recommendations,
      "foot-adjustments",
      "warning",
      "Précision des pieds",
      `${metrics.footAdjustments.total} repositionnements courts candidats, davantage à ${side}. Les contacts avec les prises ne sont pas vérifiés ; revoir les passages avant de conclure à une imprécision.`,
    );
  }

  if (hasMotionCoverage(metrics, "motionSeconds") && metrics.dynamicMoves >= 3) {
    pushRecommendation(
      recommendations,
      "dynamic-moves",
      "info",
      "Dynamisme",
      `${metrics.dynamicMoves} pics de vitesse corporelle détectés. Ils peuvent correspondre à des mouvements dynamiques ou à des corrections rapides.`,
    );
  }

  if (metrics.motionObservation && !["motionSeconds", "pauseSeconds", "feetSeconds"].every(key => hasMotionCoverage(metrics, key))) {
    pushRecommendation(recommendations, "limited-motion-coverage", "info", "Couverture temporelle partielle", "Les intervalles où le fond ou les articulations ne sont pas assez stables sont exclus. L’absence de signal ne démontre pas l’absence de mouvement ou de repos.");
  }

  if (!recommendations.length) {
    pushRecommendation(
      recommendations,
      "no-major-signal",
      "success",
      "Analyse stable",
      "Aucun signal mécanique majeur n’a dépassé les seuils actuels. Cela ne signifie pas que la technique est optimale.",
    );
  }

  return recommendations;
}
