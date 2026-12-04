import { z } from "zod";
import { DEFAULT_THEME_ID, THEME_IDS } from "@/features/theme/theme-ids";
import { m } from "@/paraglide/messages";
import {
  canonicalizeNavHref,
  isNavHref,
  NAV_LINK_CHILDREN_MAX,
  NAV_LINK_LABEL_MAX,
  NAV_LINKS_MAX,
} from "./utils/nav-links";
import {
  FOOTER_NOTE_TEXT_MAX,
  FOOTER_NOTES_MAX,
  isFooterNoteHref,
} from "./utils/footer-notes";
import { SOCIAL_PLATFORM_KEYS } from "./utils/social-platforms";

const SocialLinkSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORM_KEYS),
  url: z.string(),
  icon: z.string().optional(),
  label: z.string().optional(),
});

export const PRIMARY_HUE_MIN = 0;
export const PRIMARY_HUE_MAX = 360;
export const BANNER_FOCUS_MIN = 0;
export const BANNER_FOCUS_MAX = 100;
export const TAGLINE_MAX = 80;
export const SITE_DESCRIPTION_MAX = 300;

/** The Theme ids live with the Theme registry; Site Config only checks them. */
export {
  DEFAULT_THEME_ID,
  isThemeId,
  THEME_IDS,
  type ThemeId,
} from "@/features/theme/theme-ids";

/** What the navigation shows as the site's mark. */
export const BRAND_MARKS = ["default", "siteIcon", "avatar", "none"] as const;
export type BrandMark = (typeof BRAND_MARKS)[number];

function createSiteTextSchema(max: number) {
  return z.string().trim().max(max);
}

const NAV_HREF_MESSAGE = "Please enter a root-relative path or http(s) URL";
const NavLabelSchema = createSiteTextSchema(NAV_LINK_LABEL_MAX).pipe(
  z.string().min(1),
);
const NavHrefSchema = z.string().trim().refine(isNavHref, {
  message: NAV_HREF_MESSAGE,
});

/**
 * A link inside a group. One that nests links of its own is rejected; any
 * other key it carries is stripped, as elsewhere in Site Config.
 */
const NavLinkChildSchema = z.object({
  label: NavLabelSchema,
  href: NavHrefSchema,
  children: z
    .never({ error: "A link inside a group cannot have children" })
    .optional(),
});

/**
 * A custom link as it is saved: one object for a link and a group, so a
 * form can turn the one into the other. Non-empty `children` make it a
 * group, whose `href` is ignored and not saved; otherwise `href` is required.
 */
const NavLinkInputSchema = z
  .object({
    label: NavLabelSchema,
    href: z
      .string()
      .trim()
      .optional()
      .describe(
        "Where the link leads: a root-relative path or an http(s) URL. Required unless children is non-empty; a group's href is ignored and not saved.",
      ),
    children: z
      .array(NavLinkChildSchema)
      .max(NAV_LINK_CHILDREN_MAX)
      .optional()
      .describe(
        `The links of a group, at most ${NAV_LINK_CHILDREN_MAX}, each a label and an href. Non-empty makes the entry a group: it opens a menu of these links and leads nowhere itself. A child cannot have children of its own.`,
      ),
  })
  .superRefine((link, ctx) => {
    if (link.children?.length) return;
    if (!link.href || !isNavHref(link.href))
      ctx.addIssue({
        code: "custom",
        message: NAV_HREF_MESSAGE,
        path: ["href"],
      });
  })
  .describe(
    "A custom navigation link, or a group of links when children is non-empty.",
  );

/** A custom link as Site Config is read: a group, or a link. */
const NavLinkSchema = z.union([
  z.object({
    label: NavLabelSchema,
    children: z
      .array(z.object({ label: NavLabelSchema, href: NavHrefSchema }))
      .min(1)
      .max(NAV_LINK_CHILDREN_MAX),
  }),
  z.object({ label: NavLabelSchema, href: NavHrefSchema }),
]);

const NavLinkRowFormSchema = z.object({ label: z.string(), href: z.string() });

/** The issues of one row of the links form, at `path`. */
function navLinkRowIssues(
  link: { label: string; href?: string },
  path: Array<string | number>,
  ctx: z.RefinementCtx,
  { href = true }: { href?: boolean } = {},
) {
  if (!link.label) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_nav_label_required(),
      path: [...path, "label"],
    });
  } else if (link.label.length > NAV_LINK_LABEL_MAX) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_too_long({
        max: NAV_LINK_LABEL_MAX,
      }),
      path: [...path, "label"],
    });
  }
  if (!href) return;
  if (!link.href) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_nav_href_required(),
      path: [...path, "href"],
    });
  } else if (!isNavHref(link.href)) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_invalid_nav_href(),
      path: [...path, "href"],
    });
  }
}

function createNavLinksFormSchema() {
  return z
    .array(
      NavLinkRowFormSchema.extend({
        href: z.string().optional(),
        children: z
          .array(NavLinkRowFormSchema)
          .max(NAV_LINK_CHILDREN_MAX)
          .optional(),
      }),
    )
    .max(NAV_LINKS_MAX)
    .transform((links) =>
      links.map((link) => {
        const label = link.label.trim();
        // A group keeps its links and drops its own address.
        if (link.children?.length) {
          return {
            label,
            children: link.children.map((child) => ({
              label: child.label.trim(),
              href: canonicalizeNavHref(child.href),
            })),
          };
        }
        return { label, href: canonicalizeNavHref(link.href ?? "") };
      }),
    )
    .superRefine((links, ctx) => {
      links.forEach((link, index) => {
        if (link.children) {
          navLinkRowIssues(link, [index], ctx, { href: false });
          link.children.forEach((child, childIndex) =>
            navLinkRowIssues(child, [index, "children", childIndex], ctx),
          );
          return;
        }
        if (!link.label && !link.href) return;
        navLinkRowIssues(link, [index], ctx);
      });
    });
}

/** A site asset address, such as an upload answers: root-relative. */
function isFooterNoteIcon(value: string) {
  return value.startsWith("/") && !value.startsWith("//");
}

const FooterNoteSchema = z
  .object({
    text: createSiteTextSchema(FOOTER_NOTE_TEXT_MAX)
      .pipe(z.string().min(1))
      .describe(
        `Plain text, at most ${FOOTER_NOTE_TEXT_MAX} characters, trimmed. {year} becomes the current year and {author} the Site Config author; there is no other templating, and HTML or Markdown shows as typed.`,
      ),
    href: z
      .string()
      .trim()
      .refine(isFooterNoteHref, { message: "Please enter an http(s) URL" })
      .optional()
      .describe("Where the note links to, in a new tab: an http(s) URL."),
    icon: z
      .string()
      .refine(isFooterNoteIcon, {
        message: "Please enter a root-relative path",
      })
      .optional()
      .describe(
        "Icon shown small before the text: the address a site asset upload under footer/ answered.",
      ),
  })
  .describe("A Footer Note: a line of text with an optional link and icon.");

const FooterNotesSchema = z.array(FooterNoteSchema).max(FOOTER_NOTES_MAX);

/** The issues of one note of the Footer Notes form, at `index`. */
function footerNoteIssues(
  note: { text: string; href?: string; icon?: string },
  index: number,
  ctx: z.RefinementCtx,
) {
  if (!note.text) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_footer_note_text_required(),
      path: [index, "text"],
    });
  } else if (note.text.length > FOOTER_NOTE_TEXT_MAX) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_too_long({
        max: FOOTER_NOTE_TEXT_MAX,
      }),
      path: [index, "text"],
    });
  }
  if (note.href && !isFooterNoteHref(note.href)) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_invalid_footer_note_href(),
      path: [index, "href"],
    });
  }
  if (note.icon && !isFooterNoteIcon(note.icon)) {
    ctx.addIssue({
      code: "custom",
      message: m.settings_site_validation_invalid_asset_path(),
      path: [index, "icon"],
    });
  }
}

/** The form's rows, with an empty link or icon left out of what is saved. */
function createFooterNotesFormSchema() {
  return z
    .array(
      z.object({
        text: z.string(),
        href: z.string().optional(),
        icon: z.string().optional(),
      }),
    )
    .max(FOOTER_NOTES_MAX)
    .transform((notes) =>
      notes.map((note) => {
        // A bare host gets https://, as the navigation links do.
        const href = canonicalizeNavHref(note.href ?? "");
        const icon = note.icon?.trim() ?? "";
        return {
          text: note.text.trim(),
          ...(href && { href }),
          ...(icon && { icon }),
        };
      }),
    )
    .superRefine((notes, ctx) => {
      notes.forEach((note, index) => footerNoteIssues(note, index, ctx));
    });
}

function createSiteTextFormSchema(max: number) {
  return z
    .string()
    .trim()
    .max(max, m.settings_site_validation_too_long({ max }));
}

function createAssetRefSchema() {
  return z.string().refine((value) => value === "" || value.startsWith("/"), {
    message: "Please enter a root-relative path",
  });
}

function createAssetRefFormSchema() {
  return z.string().refine((value) => value === "" || value.startsWith("/"), {
    message: m.settings_site_validation_invalid_asset_ref(),
  });
}

function isExternalImageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function createBackgroundImageRefSchema() {
  return z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" || value.startsWith("/") || isExternalImageUrl(value),
      {
        message: "Please enter a root-relative path or http(s) URL",
      },
    );
}

function createBackgroundImageRefFormSchema() {
  return z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" || value.startsWith("/") || isExternalImageUrl(value),
      {
        message: m.settings_site_validation_invalid_background_image_ref(),
      },
    );
}

function createAssetPathSchema() {
  return z.string().refine((value) => value.startsWith("/"), {
    message: "Please enter a root-relative path",
  });
}

function createAssetPathFormSchema() {
  return z.string().refine((value) => value.startsWith("/"), {
    message: m.settings_site_validation_invalid_asset_path(),
  });
}

function createOptionalAssetPathSchema() {
  return z.union([createAssetPathSchema(), z.literal("")]);
}

function createOptionalAssetPathFormSchema() {
  return z.union([createAssetPathFormSchema(), z.literal("")]);
}

function createHueSchema() {
  return z
    .number()
    .int()
    .min(PRIMARY_HUE_MIN)
    .max(PRIMARY_HUE_MAX, {
      message: `Value must be between ${PRIMARY_HUE_MIN} and ${PRIMARY_HUE_MAX}`,
    });
}

function createHueFormSchema() {
  return z.number().int().min(PRIMARY_HUE_MIN).max(PRIMARY_HUE_MAX, {
    message: m.settings_site_validation_hue_range(),
  });
}

const focusCoordinate = z
  .number()
  .int()
  .min(BANNER_FOCUS_MIN)
  .max(BANNER_FOCUS_MAX);

export const BannerImageSchema = createBackgroundImageRefSchema().describe(
  "Banner image: a root-relative path, an http(s) URL, or an empty string for none. Every Theme shows it.",
);
export const BannerFocusSchema = z
  .object({ x: focusCoordinate, y: focusCoordinate })
  .describe(
    "Point of the banner image kept in view when a Theme crops it, in percent from the left (x) and the top (y). 50/50 is the centre.",
  );
export const AvatarSchema = createAssetRefSchema().describe(
  "Author avatar: a root-relative path, or an empty string for none.",
);
export const PrimaryHueSchema = createHueSchema().describe(
  "Primary colour hue in degrees (0–360). Public pages, the Admin workbench and emails derive their accent colours from it.",
);
export const BrandMarkSchema = z
  .enum(BRAND_MARKS)
  .describe(
    "What the navigation shows as the site's mark: default (the built-in icon), siteIcon (the uploaded site icon), avatar, or none.",
  );
export const TaglineSchema = createSiteTextSchema(TAGLINE_MAX).describe(
  "Short line a Theme may show on the home page banner. Empty for none.",
);
export const ThemeIdSchema = z
  .enum(THEME_IDS)
  .describe(
    `Theme the public pages use: ${THEME_IDS.join(", ")}. A saved id that this version does not offer is read as ${DEFAULT_THEME_ID}.`,
  );
/** One option value. Flat, so the settings form can type the options. */
export const ThemeOptionValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);
/** Options of one Theme; each Theme defines its own keys. */
const ThemeOptionsSchema = z.record(z.string(), ThemeOptionValueSchema);
export const ThemeOptionsByIdSchema = z
  .record(z.string(), ThemeOptionsSchema)
  .describe(
    "Options of each Theme, keyed by Theme id; each Theme defines its own keys. Options of a Theme that is not selected are kept.",
  );

/**
 * Where the banner image, avatar and hue lived before they were shared by all
 * Themes. Written as a copy of the shared fields for one release, so an older
 * build reading the same row still shows them; read only when a shared field
 * is missing.
 */
function createLegacyFuwariSchema() {
  return z
    .object({
      homeBg: createBackgroundImageRefSchema().optional(),
      avatar: createAssetRefSchema().optional(),
      primaryHue: createHueSchema().optional(),
    })
    .describe(
      "Deprecated copy of bannerImage, avatar and primaryHue for older versions. It is rewritten on every save and only read when the shared field is omitted.",
    );
}

export const FullSiteConfigSchema = z.object({
  title: createSiteTextSchema(120),
  author: createSiteTextSchema(80),
  description: createSiteTextSchema(SITE_DESCRIPTION_MAX),
  social: z.array(SocialLinkSchema),
  navLinks: z.array(NavLinkSchema).max(NAV_LINKS_MAX),
  footerNotes: FooterNotesSchema,
  icons: z.object({
    // Empty when an uploaded raster icon has no SVG beside it, so the tab
    // shows the uploaded icon rather than the default vector one.
    faviconSvg: createOptionalAssetPathSchema(),
    favicon96: createAssetPathSchema(),
    appleTouchIcon: createAssetPathSchema(),
    webApp192: createAssetPathSchema(),
    webApp512: createAssetPathSchema(),
  }),
  bannerImage: BannerImageSchema,
  bannerFocus: BannerFocusSchema,
  avatar: AvatarSchema,
  primaryHue: PrimaryHueSchema,
  brandMark: BrandMarkSchema,
  tagline: TaglineSchema,
  theme: z.object({
    id: ThemeIdSchema,
    options: ThemeOptionsByIdSchema,
    fuwari: createLegacyFuwariSchema().optional(),
  }),
});

export function createSiteConfigInputFormSchema() {
  return z.object({
    title: createSiteTextFormSchema(120).optional(),
    author: createSiteTextFormSchema(80).optional(),
    description: createSiteTextFormSchema(SITE_DESCRIPTION_MAX).optional(),
    social: z.array(SocialLinkSchema).optional(),
    navLinks: createNavLinksFormSchema().optional(),
    footerNotes: createFooterNotesFormSchema().optional(),
    icons: z
      .object({
        faviconSvg: createOptionalAssetPathFormSchema().optional(),
        favicon96: createOptionalAssetPathFormSchema().optional(),
        appleTouchIcon: createOptionalAssetPathFormSchema().optional(),
        webApp192: createOptionalAssetPathFormSchema().optional(),
        webApp512: createOptionalAssetPathFormSchema().optional(),
      })
      .optional(),
    bannerImage: createBackgroundImageRefFormSchema().optional(),
    bannerFocus: BannerFocusSchema.optional(),
    avatar: createAssetRefFormSchema().optional(),
    primaryHue: createHueFormSchema().optional(),
    brandMark: BrandMarkSchema.optional(),
    tagline: createSiteTextFormSchema(TAGLINE_MAX).optional(),
    // The form edits the shared fields, so the legacy copy is not submitted.
    theme: z
      .object({
        id: ThemeIdSchema.optional(),
        options: ThemeOptionsByIdSchema.optional(),
      })
      .optional(),
  });
}

export const SiteConfigInputSchema = z.object({
  title: createSiteTextSchema(120).optional(),
  author: createSiteTextSchema(80).optional(),
  description: createSiteTextSchema(SITE_DESCRIPTION_MAX).optional(),
  social: z.array(SocialLinkSchema).optional(),
  navLinks: z
    .array(NavLinkInputSchema)
    .max(NAV_LINKS_MAX)
    .optional()
    .describe(
      `Custom links the navigation shows after its built-in entries, at most ${NAV_LINKS_MAX}. Each is a link or a group of links.`,
    ),
  footerNotes: FooterNotesSchema.optional().describe(
    `Footer Notes, at most ${FOOTER_NOTES_MAX}: the lines the footer of every public page shows in this order, whatever the Theme, such as the copyright, a filing number or a licence statement. Each text may use the placeholders {year} and {author}. Omitted, it returns to the default, the single note "© {year} {author}"; an empty list shows no note.`,
  ),
  icons: z
    .object({
      faviconSvg: createOptionalAssetPathSchema().optional(),
      favicon96: createOptionalAssetPathSchema().optional(),
      appleTouchIcon: createOptionalAssetPathSchema().optional(),
      webApp192: createOptionalAssetPathSchema().optional(),
      webApp512: createOptionalAssetPathSchema().optional(),
    })
    .optional(),
  bannerImage: BannerImageSchema.optional(),
  bannerFocus: BannerFocusSchema.optional(),
  avatar: AvatarSchema.optional(),
  primaryHue: PrimaryHueSchema.optional(),
  brandMark: BrandMarkSchema.optional(),
  tagline: TaglineSchema.optional(),
  theme: z
    .object({
      id: ThemeIdSchema.optional(),
      options: ThemeOptionsByIdSchema.optional(),
      fuwari: createLegacyFuwariSchema().optional(),
    })
    .optional(),
});

export type SiteConfig = z.infer<typeof FullSiteConfigSchema>;
export type SiteConfigInput = z.infer<typeof SiteConfigInputSchema>;
