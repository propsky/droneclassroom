/**
 * Problem reports go to Google Forms (no e-mail address on the site). `form` needs no sign-in;
 * `withFiles` takes attachments and needs a Google sign-in. It is a copy of the same form, so both
 * get the diagnostics pre-filled into `diagnosticsEntry` (the "如何重現" field, below room for the
 * steps). A form that does not know the entry simply opens empty.
 */
export const FEEDBACK = {
  form: 'https://docs.google.com/forms/d/e/1FAIpQLSfKn6Zh6P2O8r6AvLt-fA10AZx7BIEdg_dfTu4XjhEwnHA6Tw/viewform',
  diagnosticsEntry: 'entry.196503213',
  withFiles: 'https://docs.google.com/forms/d/e/1FAIpQLSeFeuGS0fjNCyfyeRID9vRAO3I4tmVm-g-lTsGEsNR-X8vOjQ/viewform',
} as const;
