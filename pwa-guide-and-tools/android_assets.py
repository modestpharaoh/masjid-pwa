#!/usr/bin/env python3
"""
Android Asset & Overlay Generator for Masjid PWA Builder.

Generates all 56 Android visual PNGs (launcher & adaptive icons, light/dark
portrait & landscape splashes, monochrome status-bar notification icons, and
Android TV Leanback banner) plus overlay XML resources and Gradle build
properties into gitignored `android/app/src/masjidCustom/` and
`android/app/masjid-build.properties`.

Optional dependency: Pillow (`pip install Pillow`). Only required when
generating Android assets; pure PWA builds remain 100% stdlib-only.
"""

import io
import os
import re
import shutil
import subprocess
import sys
from xml.sax.saxutils import escape as xml_escape

DEFAULT_APP_ID = "org.masjid.app"
DEFAULT_APP_NAME = "Masjid App"
DEFAULT_WIDGET_LABEL = "Masjid"
DEFAULT_ICON_BG = "#ffffff"
DEFAULT_SPLASH_LIGHT = "#ecfdf5"
DEFAULT_SPLASH_DARK = "#08100c"
DEFAULT_NOTIF_COLOR = "#10b981"

MIPMAP_DENSITIES = {
    "ldpi": (36, 81),
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}

NOTIF_DENSITIES = {
    "mdpi": 24,
    "hdpi": 36,
    "xhdpi": 48,
    "xxhdpi": 72,
    "xxxhdpi": 96,
}

SPLASH_SPECS = [
    ("drawable/splash.png", 320, 480, False),
    ("drawable-night/splash.png", 320, 240, True),
    ("drawable-port-ldpi/splash.png", 240, 320, False),
    ("drawable-port-mdpi/splash.png", 320, 480, False),
    ("drawable-port-hdpi/splash.png", 480, 800, False),
    ("drawable-port-xhdpi/splash.png", 720, 1280, False),
    ("drawable-port-xxhdpi/splash.png", 960, 1600, False),
    ("drawable-port-xxxhdpi/splash.png", 1280, 1920, False),
    ("drawable-land-ldpi/splash.png", 320, 240, False),
    ("drawable-land-mdpi/splash.png", 480, 320, False),
    ("drawable-land-hdpi/splash.png", 800, 480, False),
    ("drawable-land-xhdpi/splash.png", 1280, 720, False),
    ("drawable-land-xxhdpi/splash.png", 1600, 960, False),
    ("drawable-land-xxxhdpi/splash.png", 1920, 1280, False),
    ("drawable-port-night-ldpi/splash.png", 240, 320, True),
    ("drawable-port-night-mdpi/splash.png", 320, 480, True),
    ("drawable-port-night-hdpi/splash.png", 480, 800, True),
    ("drawable-port-night-xhdpi/splash.png", 720, 1280, True),
    ("drawable-port-night-xxhdpi/splash.png", 960, 1600, True),
    ("drawable-port-night-xxxhdpi/splash.png", 1280, 1920, True),
    ("drawable-land-night-ldpi/splash.png", 320, 240, True),
    ("drawable-land-night-mdpi/splash.png", 480, 320, True),
    ("drawable-land-night-hdpi/splash.png", 800, 480, True),
    ("drawable-land-night-xhdpi/splash.png", 1280, 720, True),
    ("drawable-land-night-xxhdpi/splash.png", 1600, 960, True),
    ("drawable-land-night-xxxhdpi/splash.png", 1920, 1280, True),
]


def _require_pillow():
    try:
        from PIL import Image, ImageDraw, ImageFilter  # noqa: F401
        return Image, ImageDraw, ImageFilter
    except ImportError as exc:
        raise RuntimeError(
            "Pillow is required to generate Android visual assets. "
            "Install it with: pip install Pillow (or apt install python3-pil)"
        ) from exc


def parse_hex_color(value, fallback="#ffffff"):
    """Parse #RGB, #RRGGBB, or #AARRGGBB into an (R, G, B, A) tuple."""
    raw = str(value or "").strip()
    if not raw.startswith("#"):
        raw = fallback
    hex_str = raw.lstrip("#")
    if len(hex_str) == 3 and re.fullmatch(r"[0-9a-fA-F]{3}", hex_str):
        hex_str = "".join(c * 2 for c in hex_str)
    if len(hex_str) == 6 and re.fullmatch(r"[0-9a-fA-F]{6}", hex_str):
        return (
            int(hex_str[0:2], 16),
            int(hex_str[2:4], 16),
            int(hex_str[4:6], 16),
            255,
        )
    if len(hex_str) == 8 and re.fullmatch(r"[0-9a-fA-F]{8}", hex_str):
        return (
            int(hex_str[2:4], 16),
            int(hex_str[4:6], 16),
            int(hex_str[6:8], 16),
            int(hex_str[0:2], 16),
        )
    if raw != fallback:
        return parse_hex_color(fallback, "#ffffff")
    return (255, 255, 255, 255)


def normalize_hex_color(value, fallback):
    """Return a clean #RRGGBB hex string."""
    r, g, b, _ = parse_hex_color(value, fallback)
    return f"#{r:02x}{g:02x}{b:02x}"


def compute_version_code(app_version, explicit_code=None):
    """Compute a Play-Store-safe monotonic integer versionCode."""
    if explicit_code is not None and str(explicit_code).strip() != "":
        try:
            code = int(str(explicit_code).strip())
            if code > 0:
                return code
        except ValueError:
            pass
    match = re.match(r"^(\d+)\.(\d+)\.(\d+)", str(app_version or "").strip())
    if match:
        major, minor, patch = int(match.group(1)), int(match.group(2)), int(match.group(3))
        code = major * 10000 + minor * 100 + patch
        if code > 0:
            return code
    return 1


def slugify(value, fallback="masjid"):
    raw = re.sub(r"[^a-z0-9]+", "-", str(value or "").strip().lower()).strip("-")
    return raw or fallback


def validate_app_id(app_id):
    cleaned = str(app_id or "").strip()
    if not cleaned:
        return DEFAULT_APP_ID
    if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+", cleaned):
        raise ValueError(
            f"Invalid androidAppId '{cleaned}'. Expected reverse-domain format like 'com.mymasjid.app'."
        )
    return cleaned


def _xml_android_string(value):
    """Escape text for Android strings.xml (XML entities + single/double quotes)."""
    escaped = xml_escape(str(value or ""))
    escaped = escaped.replace("\\", "\\\\")
    escaped = escaped.replace("'", "\\'")
    escaped = escaped.replace('"', '\\"')
    return escaped


def _load_raster_image(path):
    """Load PNG/WebP (or rasterize SVG via rsvg-convert/inkscape if present) as RGBA Image."""
    Image, _, _ = _require_pillow()
    if not path or not os.path.isfile(path):
        raise FileNotFoundError(f"Image source not found: {path}")

    ext = os.path.splitext(path)[1].lower()
    if ext == ".svg":
        # Try rsvg-convert first, then inkscape
        rsvg = shutil.which("rsvg-convert")
        if rsvg:
            proc = subprocess.run(
                [rsvg, "-w", "1024", "-h", "1024", "--keep-aspect-ratio", path],
                capture_output=True,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout:
                return Image.open(io.BytesIO(proc.stdout)).convert("RGBA")
        raise RuntimeError(
            f"Cannot rasterize SVG '{os.path.basename(path)}' without rsvg-convert. "
            "Please provide a PNG or WebP logo (or upload custom-android-icon.png)."
        )

    with Image.open(path) as img:
        return img.convert("RGBA")


def _trim_transparent(img):
    """Crop away fully transparent outer padding so icons fill their target area evenly."""
    alpha = img.getchannel("A")
    bbox = alpha.getbbox()
    if bbox:
        return img.crop(bbox)
    return img


def _fit_contain(img, max_w, max_h):
    Image, _, _ = _require_pillow()
    w, h = img.size
    if w == 0 or h == 0:
        return img.resize((max(1, max_w), max(1, max_h)), Image.Resampling.LANCZOS)
    scale = min(max_w / w, max_h / h)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    return img.resize((new_w, new_h), Image.Resampling.LANCZOS)


def _fit_cover(img, target_w, target_h):
    Image, _, _ = _require_pillow()
    w, h = img.size
    if w == 0 or h == 0:
        return img.resize((target_w, target_h), Image.Resampling.LANCZOS)
    scale = max(target_w / w, target_h / h)
    new_w = max(target_w, int(round(w * scale)))
    new_h = max(target_h, int(round(h * scale)))
    resized = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
    left = (new_w - target_w) // 2
    top = (new_h - target_h) // 2
    return resized.crop((left, top, left + target_w, top + target_h))


def _paste_centered(canvas, overlay):
    cx = (canvas.width - overlay.width) // 2
    cy = (canvas.height - overlay.height) // 2
    canvas.alpha_composite(overlay, (cx, cy))


def _save_png(img, dest_path):
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    img.save(dest_path, format="PNG", optimize=True)


def _make_monochrome_silhouette(img):
    """Convert a logo into an Android-compliant white-on-transparent notification mask."""
    Image, _, _ = _require_pillow()
    rgba = img.convert("RGBA")
    w, h = rgba.size
    pixels = rgba.load()

    # Detect whether corners are already transparent
    corners = [
        pixels[0, 0][3],
        pixels[w - 1, 0][3],
        pixels[0, h - 1][3],
        pixels[w - 1, h - 1][3],
    ]
    has_transparent_bg = sum(1 for a in corners if a < 200) >= 2

    out = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    out_px = out.load()

    for y in range(h):
        for x in range(w):
            r, g, b, a = pixels[x, y]
            if a < 10:
                continue
            if has_transparent_bg:
                # Preserve original alpha shape in pure white
                out_px[x, y] = (255, 255, 255, a)
            else:
                # Opaque background: treat bright background as transparent, dark ink as white
                lum = int(0.299 * r + 0.587 * g + 0.114 * b)
                if lum >= 240:
                    continue
                alpha_val = min(255, max(0, int((245 - lum) * 255 / 200)))
                if alpha_val > 0:
                    out_px[x, y] = (255, 255, 255, alpha_val)

    return _trim_transparent(out)


def _generate_mipmaps(logo_trimmed, res_dir, icon_bg_rgba):
    Image, ImageDraw, _ = _require_pillow()
    generated = 0

    for density, (legacy_px, adaptive_px) in MIPMAP_DENSITIES.items():
        mip_dir = os.path.join(res_dir, f"mipmap-{density}")

        # 1. Adaptive background (solid color)
        bg = Image.new("RGBA", (adaptive_px, adaptive_px), icon_bg_rgba)
        _save_png(bg, os.path.join(mip_dir, "ic_launcher_background.png"))
        generated += 1

        # 2. Adaptive foreground (logo fits inside 60% safe zone of 108dp canvas)
        fg = Image.new("RGBA", (adaptive_px, adaptive_px), (0, 0, 0, 0))
        safe_box = max(1, int(round(adaptive_px * 0.60)))
        fg_logo = _fit_contain(logo_trimmed, safe_box, safe_box)
        _paste_centered(fg, fg_logo)
        _save_png(fg, os.path.join(mip_dir, "ic_launcher_foreground.png"))
        generated += 1

        # 3. Legacy square icon (composited with slight rounded corners & 12% margin)
        sq_base = Image.new("RGBA", (legacy_px, legacy_px), icon_bg_rgba)
        sq_logo = _fit_contain(logo_trimmed, int(round(legacy_px * 0.78)), int(round(legacy_px * 0.78)))
        _paste_centered(sq_base, sq_logo)

        # Apply subtle anti-aliased rounded square mask (18% radius)
        ss = 4
        mask_big = Image.new("L", (legacy_px * ss, legacy_px * ss), 0)
        draw = ImageDraw.Draw(mask_big)
        radius = int(round(legacy_px * ss * 0.18))
        draw.rounded_rectangle(
            [0, 0, legacy_px * ss - 1, legacy_px * ss - 1],
            radius=radius,
            fill=255,
        )
        sq_mask = mask_big.resize((legacy_px, legacy_px), Image.Resampling.LANCZOS)
        sq_out = Image.new("RGBA", (legacy_px, legacy_px), (0, 0, 0, 0))
        sq_out.paste(sq_base, (0, 0), sq_mask)
        _save_png(sq_out, os.path.join(mip_dir, "ic_launcher.png"))
        generated += 1

        # 4. Legacy circular icon (anti-aliased 4x supersampled circle mask)
        rd_base = Image.new("RGBA", (legacy_px, legacy_px), icon_bg_rgba)
        rd_logo = _fit_contain(logo_trimmed, int(round(legacy_px * 0.72)), int(round(legacy_px * 0.72)))
        _paste_centered(rd_base, rd_logo)

        circle_big = Image.new("L", (legacy_px * ss, legacy_px * ss), 0)
        cdraw = ImageDraw.Draw(circle_big)
        cdraw.ellipse([0, 0, legacy_px * ss - 1, legacy_px * ss - 1], fill=255)
        circle_mask = circle_big.resize((legacy_px, legacy_px), Image.Resampling.LANCZOS)
        rd_out = Image.new("RGBA", (legacy_px, legacy_px), (0, 0, 0, 0))
        rd_out.paste(rd_base, (0, 0), circle_mask)
        _save_png(rd_out, os.path.join(mip_dir, "ic_launcher_round.png"))
        generated += 1

    return generated


def _generate_splashes(logo_trimmed, res_dir, light_bg_rgba, dark_bg_rgba):
    Image, _, _ = _require_pillow()
    generated = 0

    for rel_path, width, height, is_night in SPLASH_SPECS:
        bg_color = dark_bg_rgba if is_night else light_bg_rgba
        canvas = Image.new("RGBA", (width, height), bg_color)
        short_edge = min(width, height)
        target_logo = max(24, int(round(short_edge * 0.40)))
        fitted = _fit_contain(logo_trimmed, target_logo, target_logo)
        _paste_centered(canvas, fitted)
        _save_png(canvas, os.path.join(res_dir, rel_path))
        generated += 1

    return generated


def _generate_notification_icons(notif_source_img, res_dir):
    Image, _, _ = _require_pillow()
    silhouette = _make_monochrome_silhouette(notif_source_img)
    generated = 0

    for density, px in NOTIF_DENSITIES.items():
        canvas = Image.new("RGBA", (px, px), (255, 255, 255, 0))
        inner = max(1, int(round(px * 0.84)))
        fitted = _fit_contain(silhouette, inner, inner)
        _paste_centered(canvas, fitted)
        dest = os.path.join(res_dir, f"drawable-{density}", "ic_stat_masjid.png")
        _save_png(canvas, dest)
        generated += 1

    return generated


def _generate_tv_banner(logo_trimmed, res_dir, custom_banner_img=None, bg_rgba=None):
    Image, _, _ = _require_pillow()
    width, height = 320, 180
    dest = os.path.join(res_dir, "drawable", "ic_banner.png")

    if custom_banner_img is not None:
        banner = _fit_cover(custom_banner_img, width, height)
        _save_png(banner, dest)
        return 1

    base_bg = bg_rgba or parse_hex_color(DEFAULT_ICON_BG)
    banner = Image.new("RGBA", (width, height), base_bg)
    fitted = _fit_contain(logo_trimmed, 240, 132)
    _paste_centered(banner, fitted)

    _save_png(banner, dest)
    return 1


def generate_all_png_assets(
    res_dir,
    logo_path,
    notif_icon_path=None,
    tv_banner_path=None,
    icon_bg_color=DEFAULT_ICON_BG,
    splash_bg_light=DEFAULT_SPLASH_LIGHT,
    splash_bg_dark=DEFAULT_SPLASH_DARK,
    accent_color="#db8d0d",
):
    """Generate all 56 Android PNG assets into `res_dir`."""
    logo_img = _load_raster_image(logo_path)
    logo_trimmed = _trim_transparent(logo_img)

    notif_img = _load_raster_image(notif_icon_path) if notif_icon_path else logo_img
    banner_img = _load_raster_image(tv_banner_path) if tv_banner_path else None

    icon_bg_rgba = parse_hex_color(icon_bg_color, DEFAULT_ICON_BG)
    light_bg_rgba = parse_hex_color(splash_bg_light, DEFAULT_SPLASH_LIGHT)
    dark_bg_rgba = parse_hex_color(splash_bg_dark, DEFAULT_SPLASH_DARK)
    accent_rgba = parse_hex_color(accent_color, "#db8d0d")

    count = 0
    count += _generate_mipmaps(logo_trimmed, res_dir, icon_bg_rgba)
    count += _generate_splashes(logo_trimmed, res_dir, light_bg_rgba, dark_bg_rgba)
    count += _generate_notification_icons(notif_img, res_dir)
    count += _generate_tv_banner(
        logo_trimmed,
        res_dir,
        custom_banner_img=banner_img,
        bg_rgba=icon_bg_rgba,
    )
    return count


def write_overlay_strings_xml(res_dir, params):
    """Write android/app/src/masjidCustom/res/values/strings.xml with masjid branding."""
    app_id = validate_app_id(params.get("androidAppId"))
    masjid_name = str(params.get("masjidName") or "").strip() or DEFAULT_WIDGET_LABEL
    app_name = str(params.get("androidAppName") or "").strip() or f"{masjid_name} App"
    widget_label = str(params.get("androidWidgetLabel") or "").strip() or masjid_name
    tts_name = str(params.get("androidTtsMasjidName") or "").strip() or masjid_name

    # Keep %1$s placeholder if tts_name matches masjid_name dynamically, or bake tts_name cleanly
    # MasjidMediaService calls getString(R.string.aa_tts_intro, masjidName).
    # Providing explicit tts_name via a static string works, OR keeping %1$s lets app-config.json drive it.
    # If user explicitly specified androidTtsMasjidName, bake it directly when different;
    # otherwise use %1$s so app-config.json stays the single source of truth.
    explicit_tts = str(params.get("androidTtsMasjidName") or "").strip()
    if explicit_tts:
        aa_tts_intro = f"Assalamu Alaikum. Here are today's prayer times for {explicit_tts}."
    else:
        aa_tts_intro = "Assalamu Alaikum. Here are today's prayer times for %1$s."

    xml_content = f"""<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">{_xml_android_string(app_name)}</string>
    <string name="title_activity_main">{_xml_android_string(app_name)}</string>
    <string name="package_name">{_xml_android_string(app_id)}</string>
    <string name="custom_url_scheme">{_xml_android_string(app_id)}</string>
    <string name="widget_masjid_label">{_xml_android_string(widget_label)}</string>
    <string name="aa_tts_intro">{_xml_android_string(aa_tts_intro)}</string>
</resources>
"""
    dest = os.path.join(res_dir, "values", "strings.xml")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w", encoding="utf-8") as f:
        f.write(xml_content)
    return dest


def write_overlay_colors_xml(res_dir, params):
    """Write optional android/app/src/masjidCustom/res/values/colors.xml if splash/brand colors customized."""
    splash_light = normalize_hex_color(params.get("androidSplashBgLight"), DEFAULT_SPLASH_LIGHT)
    splash_dark = normalize_hex_color(params.get("androidSplashBgDark"), DEFAULT_SPLASH_DARK)
    notif_color = normalize_hex_color(params.get("androidNotifIconColor"), DEFAULT_NOTIF_COLOR)

    lines = ['<?xml version="1.0" encoding="utf-8"?>', "<resources>"]
    if notif_color.lower() != DEFAULT_NOTIF_COLOR:
        lines.append(f'    <color name="colorPrimary">{notif_color}</color>')
    if splash_light.lower() != DEFAULT_SPLASH_LIGHT:
        lines.append(f'    <color name="bgColor">{splash_light}</color>')
    if splash_dark.lower() != DEFAULT_SPLASH_DARK:
        lines.append(f'    <color name="bgColorDark">{splash_dark}</color>')
    lines.append("</resources>")

    dest = os.path.join(res_dir, "values", "colors.xml")
    if len(lines) > 3:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        return dest
    if os.path.exists(dest):
        os.remove(dest)
    return None


def write_masjid_build_properties(android_app_dir, params, signing_properties_path=None):
    """Write gitignored android/app/masjid-build.properties consumed by app/build.gradle."""
    app_id = validate_app_id(params.get("androidAppId"))
    app_version = str(params.get("appVersion") or "1.0.0").strip() or "1.0.0"
    version_code = compute_version_code(app_version, params.get("androidVersionCode"))

    lines = [
        "# Auto-generated by pwa-guide-and-tools/android_assets.py (gitignored)",
        f"applicationId={app_id}",
        f"versionCode={version_code}",
        f"versionName={app_version}",
    ]
    if signing_properties_path and os.path.isfile(signing_properties_path):
        # Escape backslashes for Java .properties compatibility
        safe_path = os.path.abspath(signing_properties_path).replace("\\", "\\\\")
        lines.append(f"signingPropertiesPath={safe_path}")

    dest = os.path.join(android_app_dir, "masjid-build.properties")
    with open(dest, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return dest


def clean_android_overlay(repo_root):
    """Remove gitignored Android customization overlay so android/ reverts to neutral defaults."""
    android_app_dir = os.path.join(repo_root, "android", "app")
    overlay_dir = os.path.join(android_app_dir, "src", "masjidCustom")
    props_file = os.path.join(android_app_dir, "masjid-build.properties")
    removed = []
    if os.path.isdir(overlay_dir):
        shutil.rmtree(overlay_dir)
        removed.append(overlay_dir)
    if os.path.isfile(props_file):
        os.remove(props_file)
        removed.append(props_file)
    return removed


def generate_android_overlay(repo_root, params, profile_dir=None, default_logo_path=None):
    """
    Generate the complete gitignored Android customization overlay for a masjid profile.

    Returns a summary dict with generated counts and paths.
    """
    android_app_dir = os.path.join(repo_root, "android", "app")
    if not os.path.isdir(android_app_dir):
        raise FileNotFoundError(f"Android app directory not found: {android_app_dir}")

    overlay_dir = os.path.join(android_app_dir, "src", "masjidCustom")
    overlay_res_dir = os.path.join(overlay_dir, "res")

    # Reset overlay res dir cleanly so stale files never linger across profile switches
    if os.path.isdir(overlay_dir):
        shutil.rmtree(overlay_dir)
    os.makedirs(overlay_res_dir, exist_ok=True)

    # Resolve visual asset sources
    def _find_profile_img(prefix):
        if not profile_dir:
            return None
        for ext in ("png", "webp", "svg"):
            cand = os.path.join(profile_dir, f"{prefix}.{ext}")
            if os.path.isfile(cand):
                return cand
        return None

    def _flag_enabled(key, default_when_absent=True):
        if key not in params or params.get(key) is None:
            return default_when_absent
        return params.get(key) in (True, "true", "on", "1", 1)

    fallback_logo = default_logo_path or os.path.join(
        repo_root, "masjid-web-app", "assets", "icons", "icon_x512.png"
    )

    logo_source = (
        (_find_profile_img("custom-android-icon") if _flag_enabled("useCustomAndroidIcon") else None)
        or (_find_profile_img("custom-masjid-logo") if _flag_enabled("useCustomLogo", default_when_absent=False) else None)
        or fallback_logo
    )
    notif_source = (
        _find_profile_img("custom-android-notif-icon")
        if _flag_enabled("useCustomAndroidNotifIcon")
        else None
    )
    if notif_source is None and logo_source == fallback_logo:
        default_mono = os.path.join(repo_root, "masjid-web-app", "assets", "icons", "icon_monochrome_x512.png")
        if os.path.isfile(default_mono):
            notif_source = default_mono

    banner_source = (
        _find_profile_img("custom-android-tv-banner")
        if _flag_enabled("useCustomAndroidTvBanner")
        else None
    )

    icon_bg = normalize_hex_color(params.get("androidIconBgColor"), DEFAULT_ICON_BG)
    splash_light = normalize_hex_color(params.get("androidSplashBgLight"), DEFAULT_SPLASH_LIGHT)
    splash_dark = normalize_hex_color(params.get("androidSplashBgDark"), DEFAULT_SPLASH_DARK)

    png_count = generate_all_png_assets(
        res_dir=overlay_res_dir,
        logo_path=logo_source,
        notif_icon_path=notif_source,
        tv_banner_path=banner_source,
        icon_bg_color=icon_bg,
        splash_bg_light=splash_light,
        splash_bg_dark=splash_dark,
    )

    strings_path = write_overlay_strings_xml(overlay_res_dir, params)
    colors_path = write_overlay_colors_xml(overlay_res_dir, params)

    signing_props = os.path.join(profile_dir, "signing.properties") if profile_dir else None
    props_path = write_masjid_build_properties(android_app_dir, params, signing_properties_path=signing_props)

    return {
        "overlayDir": overlay_dir,
        "propsFile": props_path,
        "stringsFile": strings_path,
        "colorsFile": colors_path,
        "pngCount": png_count,
        "logoSource": logo_source,
        "notifSource": notif_source or logo_source,
        "bannerSource": banner_source or "auto-generated",
        "applicationId": validate_app_id(params.get("androidAppId")),
        "versionCode": compute_version_code(params.get("appVersion"), params.get("androidVersionCode")),
        "versionName": str(params.get("appVersion") or "1.0.0").strip() or "1.0.0",
    }


def main():
    repo_root = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

    if "--generate-neutral-main-res" in sys.argv:
        main_res = os.path.join(repo_root, "android", "app", "src", "main", "res")
        neutral_logo = os.path.join(repo_root, "masjid-web-app", "assets", "icons", "icon_x512.png")
        neutral_mono = os.path.join(repo_root, "masjid-web-app", "assets", "icons", "icon_monochrome_x512.png")
        count = generate_all_png_assets(
            res_dir=main_res,
            logo_path=neutral_logo,
            notif_icon_path=neutral_mono,
            tv_banner_path=None,
            icon_bg_color=DEFAULT_ICON_BG,
            splash_bg_light=DEFAULT_SPLASH_LIGHT,
            splash_bg_dark=DEFAULT_SPLASH_DARK,
        )
        print(f"Generated {count} neutral placeholder PNGs in {main_res}")
        return

    if "--clean" in sys.argv:
        removed = clean_android_overlay(repo_root)
        print(f"Cleaned Android overlay: {removed or 'nothing to remove'}")
        return

    print("Usage:")
    print("  python3 android_assets.py --generate-neutral-main-res")
    print("  python3 android_assets.py --clean")


if __name__ == "__main__":
    main()
