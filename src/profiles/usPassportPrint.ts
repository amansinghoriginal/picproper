export const ages = ["Adult", "Child", "Baby"] as const;
export type Age = (typeof ages)[number];

export const photoTips: Record<Age, string> = {
  Adult: "Look straight ahead with both eyes open. Aim for a neutral expression and closed mouth.",
  Child: "Aim for a neutral expression with both eyes open, mouth closed and no one else in view.",
  Baby: "Closed eyes and a slight tilt are OK for babies. Keep hands, toys and pacifiers out of view.",
};

export const reviewPrompts: Record<Age, string> = {
  Adult: "Check for one clear face, looking straight ahead with both eyes open.",
  Child: "Check that the child faces forward, eyes open, with no one else in view.",
  Baby: "Only the baby should be visible. The eyes can be closed.",
};

export const photoAdvice = [
  "Use a sharp, unaltered color photo from the last six months. Check that it still looks like the applicant and shows no one else.",
  "Face the camera against a plain white or off-white background. Check for shadows on the face and background.",
  "Remove glasses unless medically exempt. For a religious or medical head covering, allow room for it but measure to the skull.",
  "The State Department calls for a covering in one color with no patterns or visible holes. Check that neither the covering nor its shadow hides any part of the face.",
  "Check the State Department’s documentation requirements for exceptions. PicProper doesn’t need your reasons or documents.",
];

export const printScope =
  "For U.S. paper applications, not online renewal. PicProper is independent of the State Department and can’t guarantee acceptance.";

export const usPassportPrint = {
  id: "us/passport/print",
  version: 1,
  checkedOn: "2026-12-24",
  sources: [
    "https://travel.state.gov/en/passports/apply/help/photos.html",
    "https://fam.state.gov/FAM/08FAM/08FAM040201.html",
  ],
  onlineRenewal:
    "https://travel.state.gov/en/passports/renew-replace/online/upload-digital-photo.html",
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
const { min, max } = requirements.headHeight;
export const headRange = `${min} to ${max === 1.375 ? "1⅜" : max} inches`;
export const warningText = {
  "head-size": `Zoom until the head measures ${headRange}, from chin to crown.`,
  headroom: "Too little space above the head. Move the photo down or zoom out.",
  "horizontal-offset": "Move the photo left or right to center the face.",
  roll: "Rotate the photo to level the eyes.",
  resolution: `Fewer than ${preferences.minSourceWidth} source pixels across. Zoom out or choose a larger original.`,
};

export const printTile = {
  width: requirements.width * preferences.pixelsPerInch,
  height: requirements.height * preferences.pixelsPerInch,
} as const;
