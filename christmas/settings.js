export const christmasFields = {
  enabled: ["크리스마스 시즌 효과", true],
  decemberOnly: ["12월에만 자동 활성화", true],
  header: ["상단 장식 표시", true],
  headerSize: ["상단 장식 크기", 1, .55, 1.25],
  lightPower: ["전구 발광 강도", .85, 0, 1.6],
  lightSpeed: ["전구 점멸 속도", .8, 0, 1.5],
  bokehPower: ["배경 보케 밝기", .75, 0, 1.5],
  bokehSize: ["배경 보케 크기", 1, .5, 1.8],
  bokehDensity: ["배경 보케 밀도", .85, 0, 1.5],
  snowSize: ["눈 입자 크기", 1, .5, 1.8],
  snowPower: ["눈 밝기", .9, 0, 1.5],
  snowDensity: ["눈 밀도", .8, 0, 1.5],
  snowSpeed: ["눈 낙하 속도", 1, 0, 1.8]
};

export function christmasSettings(values) {
  return Object.fromEntries(Object.entries(christmasFields).map(([key, [, initial, min, max]]) => {
    const value = values?.[key];
    return [key, typeof initial === "boolean" ? (typeof value === "boolean" ? value : initial)
      : Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : initial];
  }));
}

export function christmasActive(settings, date = new Date()) {
  return settings.enabled && (!settings.decemberOnly || date.getMonth() === 11);
}
