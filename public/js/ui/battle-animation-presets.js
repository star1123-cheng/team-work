const genericTimings = {
  full: [370, 750, 1800],
  simple: [150, 390, 900],
  reduced: [80, 240, 560],
};

export function getBattleAnimationTiming(mode) {
  // 角色專屬設定將在立繪接入時加入。目前共用既有演出的節奏。
  const [releaseMs, impactMs, durationMs] = genericTimings[mode] ?? genericTimings.full;
  return { releaseMs, impactMs, durationMs };
}
