export const ages = ["Adult", "Child", "Baby"] as const;
export type Age = (typeof ages)[number];

export const photoTips: Record<Age, string> = {
  Adult: "Look straight at the camera with both eyes open and a neutral expression.",
  Child: "Keep both eyes open and make sure no one else is in the photo.",
  Baby: "Closed eyes are OK for babies. Keep hands, toys and pacifiers out of the photo.",
};

export const usPassportPrint = {
  id: "us/passport/print",
  version: 1,
  checkedOn: "2026-12-24",
  sources: [
    "https://travel.state.gov/en/passports/apply/help/photos.html",
    "https://fam.state.gov/FAM/08FAM/08FAM040201.html",
  ],
  requirements: {
    unit: "in",
    width: 2,
    height: 2,
    headHeight: { min: 1, max: 1 + 3 / 8 },
    copies: 1,
  },
  allowedOperations: ["crop", "rotate", "uniform-scale"],
  marks: ["leftEye", "rightEye", "crown", "chin"],
  preferences: {
    pixelsPerInch: 300,
    targetHeadHeight: 0.6,
    targetHeadroom: 0.1,
    minHeadroom: 0.05,
    maxHorizontalOffset: 0.05,
    maxRollDegrees: { Adult: 3, Child: 3, Baby: null },
    minSourceWidth: 600,
    eyeHeightFromBottom: {
      min: 0.5625,
      max: 0.6875,
      source:
        "https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html",
    },
  },
} as const;

const { requirements, preferences } = usPassportPrint;
export const printTile = {
  width: requirements.width * preferences.pixelsPerInch,
  height: requirements.height * preferences.pixelsPerInch,
} as const;
