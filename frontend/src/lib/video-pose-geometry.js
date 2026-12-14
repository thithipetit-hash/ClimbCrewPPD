import { correctImageAspect } from "./video-analysis-observations.js";

const LANDMARK = Object.freeze({
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
});

export function distance(a, b) {
  if (!a || !b) return 0;
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
}

function midpoint(a, b) {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function angleDegrees(a, b, c) {
  if (!a || !b || !c) return null;
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const denominator = Math.hypot(bax, bay) * Math.hypot(bcx, bcy);
  if (!denominator) return null;
  const cosine = Math.min(1, Math.max(-1, ((bax * bcx) + (bay * bcy)) / denominator));
  return Math.acos(cosine) * (180 / Math.PI);
}

export function visibleLandmark(landmarks, index, minVisibility) {
  const point = landmarks?.[index];
  if (!point) return null;
  const visibility = Number(point.visibility ?? 1);
  return Number.isFinite(visibility) && visibility >= minVisibility ? point : null;
}

export function buildFramePose(landmarks, rules, aspectRatio) {
  const point = (index) => correctImageAspect(visibleLandmark(landmarks, index, rules.minVisibility), aspectRatio);
  const leftShoulder = point(LANDMARK.LEFT_SHOULDER);
  const rightShoulder = point(LANDMARK.RIGHT_SHOULDER);
  const leftHip = point(LANDMARK.LEFT_HIP);
  const rightHip = point(LANDMARK.RIGHT_HIP);
  const shoulderCenter = midpoint(leftShoulder, rightShoulder);
  const hipCenter = midpoint(leftHip, rightHip);
  const torsoLength = distance(shoulderCenter, hipCenter);

  if (!shoulderCenter || !hipCenter || torsoLength < 0.01) return null;

  return {
    hipCenter,
    torsoLength,
    leftWrist: point(LANDMARK.LEFT_WRIST),
    rightWrist: point(LANDMARK.RIGHT_WRIST),
    leftAnkle: point(LANDMARK.LEFT_ANKLE),
    rightAnkle: point(LANDMARK.RIGHT_ANKLE),
    leftFoot: point(31), rightFoot: point(32),
    leftFootSecondary: point(29), rightFootSecondary: point(30),
    leftHand: midpoint(point(17), point(19)), rightHand: midpoint(point(18), point(20)),
    leftHandSecondary: point(15), rightHandSecondary: point(16),
    leftHip,
    rightHip,
    shoulderCenter,
    leftShoulder,
    rightShoulder,
    leftElbowAngle: angleDegrees(leftShoulder, point(LANDMARK.LEFT_ELBOW), point(LANDMARK.LEFT_WRIST)),
    rightElbowAngle: angleDegrees(rightShoulder, point(LANDMARK.RIGHT_ELBOW), point(LANDMARK.RIGHT_WRIST)),
    leftKneeAngle: angleDegrees(leftHip, point(LANDMARK.LEFT_KNEE), point(LANDMARK.LEFT_ANKLE)),
    rightKneeAngle: angleDegrees(rightHip, point(LANDMARK.RIGHT_KNEE), point(LANDMARK.RIGHT_ANKLE)),
  };
}
