export const ages = ["Adult", "Child", "Baby"] as const;
export type Age = (typeof ages)[number];

export const photoTips: Record<Age, string> = {
  Adult: "Look straight at the camera with both eyes open and a neutral expression.",
  Child: "Keep both eyes open and make sure no one else is in the photo.",
  Baby: "Closed eyes are OK for babies. Keep hands, toys and pacifiers out of the photo.",
};
