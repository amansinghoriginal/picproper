# U.S. passport photos for print

Sources checked December 24, 2026. Recheck before release. These rules do not cover [online renewal](https://travel.state.gov/en/passports/renew-replace/online/upload-digital-photo.html), which calls for an original digital photo.

## Official guidance

Follow the [State Department photo requirements](https://travel.state.gov/en/passports/apply/help/photos.html) and [8 FAM 402.1](https://fam.state.gov/FAM/08FAM/08FAM040201.html).

- Use one sharp, unaltered color photo taken within six months. Print at 2 x 2 inches on matte or glossy photo paper. Measure 1 to 1 3/8 inches from chin to crown (50% to 68.75% of the height), excluding hair and beard.
- Center the full face, facing forward, against plain white or off-white without shadows. Prefer a neutral expression and closed mouth. No other person should appear.
- Adults and children should have both eyes open and visible. Babies may have partly or fully closed eyes, discreet support and some head tilt. Keep hands, toys and pacifiers out of the photo.
- Remove glasses unless medically exempt. Religious and medical head coverings must be one color without patterns or visible holes. Neither the covering nor its shadow may hide any part of the face. Explain the State Department’s instructions for signed statements without collecting personal details. Head covering guidance rechecked December 25, 2026.

## PicProper guidance

Level the eyes, center their midpoint horizontally, aim for 60% head height and leave about 10% above the crown. Use uniform scaling only. The optional eye band (56.25% to 68.75% from the bottom) comes from a [visa template](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html), not a separate passport rule.

Do not flag a head covering itself. Estimate the skull top beneath it for sizing, but account for the visible covering when framing. Let the user check the result.

Confirm only the checks that passed. Identify checks that could not run; missing results are not passes. A failed suggestion must not prevent manual alignment.

| Result | Behavior |
| --- | --- |
| Tip | Explain uncertain quality issues or eye position without interrupting. |
| Warning | Show warnings together, explaining rejection risk and how to fix each issue. Offer adjustment or one explicit **Use anyway** per photo. Changing points or framing revokes that photo's approval. Changing batch guidance requires review of every photo again. |
| Error | Block export for missing or invalid points, empty corners, transparent areas, unreadable originals or failed output verification. No override. |

Warn outside the official head-size range. Additional app thresholds: under 5% headroom, over 5% horizontal offset, over 3 degrees of roll except for babies, or fewer than 600 source pixels across the crop.

Warn about extra faces, facial blur, exposure, shadows or background only when reliable and pronounced in the final crop. Background blur alone does not mean the face is soft. Leave expression, obstructions and likeness to human review.

The [synthetic quality experiment](evaluation.md#final-crop-quality-experiment) and [extra-face controls](evaluation.md#final-crop-review-controls) do not justify any such warning. Both checks stay disabled pending [photographic evaluation](https://github.com/amansinghoriginal/picproper/issues/22). The alpha’s editable suggestions for eye centers and chin are starting points only. A suggestion or its absence says nothing about quality, other people or acceptance. Mark the crown manually. Check sharpness, lighting, background and other people yourself. Eye tilt measures the angle between marks, not whether the face is turned. Leave likeness, glasses, obstructions and special circumstances to human review. No explanations or documents are collected.

## Output

At 300 pixels per inch, place two 600 x 600 tiles on an 1800 x 1200 sheet. Default tile origins are `(150, 300)` and `(1050, 300)` in pixels from the sheet's top left. Keep trim marks and a 300-pixel scale line outside the tiles. Center “Check: 1 inch (25.4 mm)” below the line so the measurement travels with the print. Inset the 80-pixel PicProper icon 96 pixels from the top and right edges. Keep all guides, text and branding off the cut photos and individual downloads.

Apply copy counts before pairing. Repeat the last photo to fill an empty slot: A, B, C produce sheets A+B and C+C. Do not add a duplicate to individual downloads.

Use opaque 8-bit sRGB pixels, lossless PNG by default or high-quality JPEG. Remove all optional embedded metadata, including profiles after color conversion, thumbnails, comments and density tags.

Before offering each download, independently inspect the encoded bytes and decode the result. Block saving if format, dimensions, opacity or absence of optional metadata cannot be verified. Use generic filenames. Physical size depends on ordering a standard 4 x 6 print without scaling.
