#!/usr/bin/env python3
"""
Interactive Android Release Signing Key Helper for Masjid PWA & Android Builder.

Generates a PKCS12 4096-bit RSA release keystore OUTSIDE the Git repository
(default: ~/.android-signing/<profile>-release.jks), wires it into the profile's
gitignored `profiles/<profile>/signing.properties`, enforces 0600 file permissions,
and prints the SHA-256 fingerprint + vault backup checklist.

Uses Python 3 standard library only + `keytool` (from JDK 21).
Passwords are passed to `keytool` via `-storepass:env` so they never appear
in process arguments or shell history.

Usage:
  python3 pwa-guide-and-tools/generate-android-signing-key.py [--profile <slug>]
"""

import getpass
import json
import os
import re
import secrets
import shutil
import stat
import string
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
PROFILES_DIR = os.path.join(SCRIPT_DIR, "profiles")
ACTIVE_PROFILE_FILE = os.path.join(SCRIPT_DIR, ".active-profile")


def sanitize_profile_name(name):
    cleaned = str(name or "").strip()
    if not cleaned or cleaned in (".", ".."):
        return None
    if not re.fullmatch(r"[a-zA-Z0-9._-]+", cleaned):
        return None
    return cleaned


def list_profiles():
    out = []
    if os.path.isdir(PROFILES_DIR):
        for entry in sorted(os.listdir(PROFILES_DIR)):
            safe = sanitize_profile_name(entry)
            if safe and os.path.isfile(os.path.join(PROFILES_DIR, safe, "profile.json")):
                out.append(safe)
    return out


def read_active_profile():
    try:
        with open(ACTIVE_PROFILE_FILE, "r", encoding="utf-8") as f:
            return sanitize_profile_name(f.read())
    except FileNotFoundError:
        return None


def get_arg_value(flag):
    for i, arg in enumerate(sys.argv):
        if arg == flag and i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return None


def find_keytool():
    kt = shutil.which("keytool")
    if kt:
        return kt
    for candidate in (
        "/usr/lib/jvm/java-21-openjdk-amd64/bin/keytool",
        "/usr/lib/jvm/java-1.21.0-openjdk-amd64/bin/keytool",
        "/usr/lib/jvm/openjdk-21/bin/keytool",
    ):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def is_inside_repo(path):
    abs_target = os.path.abspath(os.path.expanduser(path))
    abs_repo = os.path.abspath(REPO_ROOT)
    return abs_target == abs_repo or abs_target.startswith(abs_repo + os.sep)


def prompt_default(label, default=""):
    suffix = f" [{default}]" if default else ""
    val = input(f"{label}{suffix}: ").strip()
    return val if val else default


def escape_dname(val):
    return str(val or "").replace("\\", "\\\\").replace(",", "\\,").replace('"', '\\"').strip()


def generate_strong_password(length=24):
    alphabet = string.ascii_letters + string.digits + "-_!@#%^&*"
    while True:
        pwd = "".join(secrets.choice(alphabet) for _ in range(length))
        if (
            any(c.islower() for c in pwd)
            and any(c.isupper() for c in pwd)
            and any(c.isdigit() for c in pwd)
            and any(c in "-_!@#%^&*" for c in pwd)
        ):
            return pwd


def escape_properties_value(val):
    return str(val).replace("\\", "\\\\").replace("\n", "").replace("\r", "")


def main():
    if "--help" in sys.argv or "-h" in sys.argv:
        print("Usage: python3 pwa-guide-and-tools/generate-android-signing-key.py [--profile <slug>]")
        sys.exit(0)

    keytool = find_keytool()
    if not keytool:
        print("ERROR: `keytool` was not found. Install OpenJDK 21 (`sudo apt install openjdk-21-jdk`).")
        sys.exit(1)

    profiles = list_profiles()
    cli_profile = get_arg_value("--profile")
    profile = sanitize_profile_name(cli_profile) if cli_profile else None

    if not profile:
        active = read_active_profile()
        private_profiles = [p for p in profiles if p != "example"]
        default_prof = active if (active and active != "example") else (private_profiles[0] if private_profiles else "")
        print(f"Available profiles: {', '.join(profiles) or '(none)'}")
        profile = sanitize_profile_name(prompt_default("Target profile slug", default_prof))

    if not profile:
        print("ERROR: A valid profile slug is required (e.g. --profile my-masjid).")
        sys.exit(1)

    if profile == "example" and "--allow-example" not in sys.argv:
        print("ERROR: Refusing to attach a real signing key to the tracked `example` profile.")
        print("Create a private gitignored profile first under pwa-guide-and-tools/profiles/<your-masjid>/.")
        sys.exit(1)

    profile_dir = os.path.join(PROFILES_DIR, profile)
    profile_json_path = os.path.join(profile_dir, "profile.json")
    if not os.path.isfile(profile_json_path):
        print(f"ERROR: Profile '{profile}' not found at {profile_json_path}.")
        sys.exit(1)

    with open(profile_json_path, "r", encoding="utf-8") as f:
        profile_data = json.load(f)

    masjid_name = str(profile_data.get("masjidName") or profile).strip()
    masjid_full = str(profile_data.get("masjidFullTitle") or masjid_name).strip()

    print("\n" + "=" * 64)
    print(f"  Android Release Signing Key Generator — Profile: {profile}")
    print("=" * 64)

    default_keystore_dir = os.path.join(os.path.expanduser("~"), ".android-signing")
    default_keystore_path = os.path.join(default_keystore_dir, f"{profile}-release.jks")
    keystore_path = os.path.abspath(
        os.path.expanduser(prompt_default("Keystore file path (MUST be outside Git repo)", default_keystore_path))
    )

    if is_inside_repo(keystore_path):
        print("\nERROR: Keystore path is inside this Git repository!")
        print("Store release keystores outside the repository (e.g. ~/.android-signing/).")
        sys.exit(1)

    if os.path.exists(keystore_path):
        print(f"\nERROR: Keystore already exists at: {keystore_path}")
        print("Refusing to overwrite an existing signing key! Back it up or choose another filename.")
        sys.exit(1)

    alias = prompt_default("Key alias", f"{profile}-release")
    if not re.fullmatch(r"[a-zA-Z0-9._-]+", alias):
        print("ERROR: Key alias must contain only letters, digits, '.', '_' or '-'.")
        sys.exit(1)

    cn = prompt_default("Certificate Common Name (CN)", masjid_full)
    ou = prompt_default("Organizational Unit (OU)", "IT")
    org = prompt_default("Organization (O)", masjid_name)
    city = prompt_default("City / Locality (L)", "Dublin")
    country = prompt_default("2-letter Country Code (C)", "IE").upper()[:2]

    print("\nKeystore Password:")
    print("  • Enter your own strong password (12+ chars recommended), OR")
    print("  • Press Enter to auto-generate a 24-character random password.")
    pwd = getpass.getpass("Password (hidden): ")
    auto_generated = False
    if not pwd:
        pwd = generate_strong_password(24)
        auto_generated = True
    else:
        if len(pwd) < 6:
            print("ERROR: Keytool requires a password of at least 6 characters.")
            sys.exit(1)
        confirm = getpass.getpass("Confirm password (hidden): ")
        if pwd != confirm:
            print("ERROR: Passwords did not match.")
            sys.exit(1)

    keystore_dir = os.path.dirname(keystore_path)
    os.makedirs(keystore_dir, exist_ok=True)
    try:
        os.chmod(keystore_dir, stat.S_IRWXU)  # 0700
    except OSError:
        pass

    dname = (
        f"CN={escape_dname(cn)}, OU={escape_dname(ou)}, "
        f"O={escape_dname(org)}, L={escape_dname(city)}, C={escape_dname(country)}"
    )

    env = os.environ.copy()
    env["ANDROID_KEYSTORE_PASS"] = pwd

    cmd = [
        keytool,
        "-genkeypair",
        "-storetype", "PKCS12",
        "-keystore", keystore_path,
        "-storepass:env", "ANDROID_KEYSTORE_PASS",
        "-alias", alias,
        "-keyalg", "RSA",
        "-keysize", "4096",
        "-validity", "10000",
        "-dname", dname,
    ]

    print("\nGenerating 4096-bit RSA PKCS12 keystore...")
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if proc.returncode != 0:
        print("ERROR: keytool failed:")
        print(proc.stderr or proc.stdout)
        sys.exit(1)

    try:
        os.chmod(keystore_path, stat.S_IRUSR | stat.S_IWUSR)  # 0600
    except OSError:
        pass

    # Write gitignored profiles/<profile>/signing.properties
    signing_props_path = os.path.join(profile_dir, "signing.properties")
    props_content = (
        "# Gitignored Android release signing configuration (auto-generated)\n"
        f"storeFile={escape_properties_value(keystore_path)}\n"
        f"storePassword={escape_properties_value(pwd)}\n"
        f"keyAlias={escape_properties_value(alias)}\n"
        f"keyPassword={escape_properties_value(pwd)}\n"
    )
    with open(signing_props_path, "w", encoding="utf-8") as f:
        f.write(props_content)
    try:
        os.chmod(signing_props_path, stat.S_IRUSR | stat.S_IWUSR)  # 0600
    except OSError:
        pass

    # Read public SHA-256 fingerprint
    sha256_line = ""
    fp_proc = subprocess.run(
        [
            keytool,
            "-list",
            "-v",
            "-keystore", keystore_path,
            "-storepass:env", "ANDROID_KEYSTORE_PASS",
            "-alias", alias,
        ],
        env=env,
        capture_output=True,
        text=True,
    )
    if fp_proc.returncode == 0:
        for line in fp_proc.stdout.splitlines():
            if "SHA256:" in line:
                sha256_line = line.strip()
                break

    print("\n" + "=" * 64)
    print("  SUCCESS — Android Release Signing Key Created!")
    print("=" * 64)
    print(f"  Keystore File:      {keystore_path} (chmod 600)")
    print(f"  Key Alias:          {alias}")
    print(f"  Signing Config:     {signing_props_path} (gitignored, chmod 600)")
    if sha256_line:
        print(f"  Certificate:        {sha256_line}")
    if auto_generated:
        print(f"  Generated Password: {pwd}")
        print("  (SAVE THIS PASSWORD IN YOUR VAULT NOW — IT WILL NOT BE SHOWN AGAIN)")
    print("\n  VAULT BACKUP CHECKLIST (Keep ALL 4 Together Securely):")
    print(f"    1. Private Keystore File:  {keystore_path}")
    print("    2. Keystore Password (storePassword)")
    print(f"    3. Key Alias:              {alias}")
    print("    4. Key Password (same as storePassword for PKCS12)")
    print("\n  NEXT COMMANDS:")
    print(f"    Signed APK (sideload/TV):  ./pwa-guide-and-tools/android_build.sh --profile {profile} --release")
    print(f"    Signed AAB (Play Store):   ./pwa-guide-and-tools/android_build.sh --profile {profile} --bundle")
    print("=" * 64 + "\n")


if __name__ == "__main__":
    main()
