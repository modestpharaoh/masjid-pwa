<?php
/**
 * Apache .htaccess automation, Nginx snippet generator, and server diagnostics.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Htaccess_Manager {

	const MARKER = 'Masjid PWA Manager';

	/**
	 * Synchronize root .htaccess, slots/.htaccess, backups/.htaccess, and app-config/.htaccess.
	 *
	 * @return array<string, mixed>
	 */
	public static function sync_all() {
		$results = array(
			'root'       => self::sync_root_rules(),
			'slots'      => self::sync_slots_htaccess(),
			'backups'    => self::sync_backups_htaccess(),
			'staging'    => self::sync_staging_htaccess(),
			'app_config' => self::sync_app_config_htaccess(),
		);
		return $results;
	}

	/**
	 * Relative path from ABSPATH to wp-content/uploads/masjid-pwa/slots (forward slashes).
	 *
	 * @return string
	 */
	public static function slots_relative_web_path() {
		$upload = wp_upload_dir();
		$base   = trailingslashit( wp_normalize_path( $upload['basedir'] ) ) . 'masjid-pwa/slots';
		$root   = trailingslashit( wp_normalize_path( ABSPATH ) );
		if ( 0 === strpos( $base, $root ) ) {
			return ltrim( substr( $base, strlen( $root ) ), '/' );
		}
		return 'wp-content/uploads/masjid-pwa/slots';
	}

	/**
	 * Build Apache rewrite rules for root .htaccess.
	 *
	 * @return string[]
	 */
	public static function build_root_lines() {
		$settings     = Masjid_PWA_Settings::get_all();
		$prod_slug    = Masjid_PWA_Settings::sanitize_slug( $settings['prod_slug'], 'prayers-web-app' );
		$dev_slug     = Masjid_PWA_Settings::sanitize_slug( $settings['dev_slug'], 'masjid-pwa-dev' );
		$dev_enabled  = ! empty( $settings['dev_enabled'] );
		$slots_rel    = self::slots_relative_web_path();
		$home_path    = (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH );
		$rewrite_base = ( '' !== $home_path ) ? trailingslashit( '/' . trim( $home_path, '/' ) ) : '/';
		if ( '//' === $rewrite_base ) {
			$rewrite_base = '/';
		}

		$lines = array(
			'<IfModule mod_rewrite.c>',
			'RewriteEngine On',
			'RewriteBase ' . $rewrite_base,
			'',
			'# Production Masjid PWA Slot -> ' . $rewrite_base . $prod_slug . '/',
			'RewriteRule ^' . preg_quote( $prod_slug, '#' ) . '$ ' . $rewrite_base . $prod_slug . '/ [R=301,L]',
			'RewriteRule ^' . preg_quote( $prod_slug, '#' ) . '/$ ' . $slots_rel . '/prod/index.html [L]',
			'RewriteRule ^' . preg_quote( $prod_slug, '#' ) . '/(.+\.[a-zA-Z0-9]+)$ ' . $slots_rel . '/prod/$1 [L]',
			'RewriteRule ^' . preg_quote( $prod_slug, '#' ) . '/(.+)$ ' . $slots_rel . '/prod/index.html [L]',
		);

		if ( $dev_enabled ) {
			$lines[] = '';
			$lines[] = '# Development / Staging Masjid PWA Slot -> ' . $rewrite_base . $dev_slug . '/';
			$lines[] = 'RewriteRule ^' . preg_quote( $dev_slug, '#' ) . '$ ' . $rewrite_base . $dev_slug . '/ [R=301,L]';
			$lines[] = 'RewriteRule ^' . preg_quote( $dev_slug, '#' ) . '/$ ' . $slots_rel . '/dev/index.html [L]';
			$lines[] = 'RewriteRule ^' . preg_quote( $dev_slug, '#' ) . '/(.+\.[a-zA-Z0-9]+)$ ' . $slots_rel . '/dev/$1 [L]';
			$lines[] = 'RewriteRule ^' . preg_quote( $dev_slug, '#' ) . '/(.+)$ ' . $slots_rel . '/dev/index.html [L]';
		}

		$lines[] = '</IfModule>';
		return $lines;
	}

	/**
	 * Write/update the managed block ABOVE `# BEGIN WordPress` in root .htaccess.
	 *
	 * @return array{ok: bool, message: string}
	 */
	public static function sync_root_rules() {
		$htaccess = ABSPATH . '.htaccess';
		$lines    = self::build_root_lines();

		if ( file_exists( $htaccess ) && ! is_writable( $htaccess ) ) {
			return array(
				'ok'      => false,
				'message' => __( 'Root .htaccess is not writable. Apply the Apache/Nginx rules manually from Server Diagnostics.', 'masjid-pwa-manager' ),
			);
		}
		if ( ! file_exists( $htaccess ) && ! is_writable( ABSPATH ) ) {
			return array(
				'ok'      => false,
				'message' => __( 'WordPress root directory is not writable to create .htaccess.', 'masjid-pwa-manager' ),
			);
		}

		$existing    = file_exists( $htaccess ) ? (string) file_get_contents( $htaccess ) : '';
		$begin       = '# BEGIN ' . self::MARKER;
		$end         = '# END ' . self::MARKER;
		$block       = $begin . "\n" . implode( "\n", $lines ) . "\n" . $end;
		$pattern     = '/^' . preg_quote( $begin, '/' ) . '.*?^' . preg_quote( $end, '/' ) . '\r?\n?/ms';

		if ( preg_match( $pattern, $existing ) ) {
			// Use preg_replace_callback so literal "$1" in Apache RewriteRules is never stripped as a regex backreference.
			$updated = preg_replace_callback(
				$pattern,
				function () use ( $block ) {
					return $block . "\n";
				},
				$existing,
				1
			);
		} elseif ( false !== strpos( $existing, '# BEGIN WordPress' ) ) {
			$updated = preg_replace_callback(
				'/^# BEGIN WordPress/m',
				function () use ( $block ) {
					return $block . "\n\n# BEGIN WordPress";
				},
				$existing,
				1
			);
		} else {
			$updated = $block . "\n\n" . ltrim( $existing );
		}

		$written = @file_put_contents( $htaccess, $updated, LOCK_EX ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		if ( false === $written ) {
			return array(
				'ok'      => false,
				'message' => __( 'Failed writing root .htaccess.', 'masjid-pwa-manager' ),
			);
		}

		return array(
			'ok'      => true,
			'message' => __( 'Root .htaccess updated cleanly.', 'masjid-pwa-manager' ),
		);
	}

	/**
	 * Remove the managed block from root .htaccess on deactivation/uninstall.
	 *
	 * @return bool
	 */
	public static function remove_root_rules() {
		$htaccess = ABSPATH . '.htaccess';
		if ( ! file_exists( $htaccess ) || ! is_writable( $htaccess ) ) {
			return false;
		}
		$existing = (string) file_get_contents( $htaccess );
		$begin    = '# BEGIN ' . self::MARKER;
		$end      = '# END ' . self::MARKER;
		$pattern  = '/^' . preg_quote( $begin, '/' ) . '.*?^' . preg_quote( $end, '/' ) . '\r?\n?\r?\n?/ms';
		$updated  = preg_replace( $pattern, '', $existing );
		return false !== @file_put_contents( $htaccess, $updated, LOCK_EX ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	}

	/**
	 * Write defensive & PWA-cache .htaccess inside wp-content/uploads/masjid-pwa/slots/.
	 *
	 * @return array{ok: bool, message: string}
	 */
	public static function sync_slots_htaccess() {
		$slots_dir = Masjid_PWA_Release_Manager::slots_dir();
		if ( ! wp_mkdir_p( $slots_dir ) ) {
			return array( 'ok' => false, 'message' => 'Could not create slots directory.' );
		}

		$content = <<<'HTACCESS'
# Managed by Masjid PWA Manager — Defense-in-depth & PWA caching rules
DirectoryIndex index.html

# Never execute PHP, scripts, dotfiles, or double-extension PHP tricks inside static PWA slots
<FilesMatch "(?:^\.|\.(?:php[0-9]?|pht|phtml|phar|phps|htaccess|htpasswd|ini|sh|bash|cgi|pl|py|rb|asp|aspx|jsp|exe)(?:\.|$))">
    <IfModule mod_authz_core.c>
        Require all denied
    </IfModule>
    <IfModule !mod_authz_core.c>
        Order allow,deny
        Deny from all
    </IfModule>
</FilesMatch>

<IfModule mod_mime.c>
    AddType application/manifest+json .webmanifest .json
    AddType application/javascript .js
    AddType font/woff2 .woff2
    AddType image/webp .webp
</IfModule>

<IfModule mod_headers.c>
    # Allow embedding inside the same WordPress domain via [masjid_pwa]
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set Content-Security-Policy "frame-ancestors 'self'"

    # Always revalidate service worker, manifest, version, and entry HTML
    <FilesMatch "^(service_worker\.js|version\.js|manifest\.json|index\.html)$">
        Header set Cache-Control "no-cache, no-store, must-revalidate"
        Header set Pragma "no-cache"
        Header set Expires "0"
    </FilesMatch>
</IfModule>
HTACCESS;

		$written = @file_put_contents( trailingslashit( $slots_dir ) . '.htaccess', $content . "\n", LOCK_EX ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		return array(
			'ok'      => false !== $written,
			'message' => false !== $written ? 'Updated slots/.htaccess.' : 'Failed writing slots/.htaccess.',
		);
	}

	/**
	 * Block all public HTTP access to wp-content/uploads/masjid-pwa/backups/.
	 *
	 * @return array{ok: bool, message: string}
	 */
	public static function sync_backups_htaccess() {
		$backups_dir = Masjid_PWA_Release_Manager::backups_dir();
		if ( ! wp_mkdir_p( $backups_dir ) ) {
			return array( 'ok' => false, 'message' => 'Could not create backups directory.' );
		}

		$content = <<<'HTACCESS'
# Managed by Masjid PWA Manager — Block public access to PWA backups
<IfModule mod_authz_core.c>
    Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
</IfModule>
HTACCESS;
		@file_put_contents( trailingslashit( $backups_dir ) . 'index.php', "<?php // Silence is golden.\n" ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		$written = @file_put_contents( trailingslashit( $backups_dir ) . '.htaccess', $content . "\n", LOCK_EX ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		return array(
			'ok'      => false !== $written,
			'message' => false !== $written ? 'Updated backups/.htaccess.' : 'Failed writing backups/.htaccess.',
		);
	}

	/**
	 * Block all public HTTP access to wp-content/uploads/masjid-pwa/staging/.
	 *
	 * @return array{ok: bool, message: string}
	 */
	public static function sync_staging_htaccess() {
		$staging_dir = Masjid_PWA_Release_Manager::staging_dir();
		if ( ! wp_mkdir_p( $staging_dir ) ) {
			return array( 'ok' => false, 'message' => 'Could not create staging directory.' );
		}

		$content = <<<'HTACCESS'
# Managed by Masjid PWA Manager — Block public access to temporary staging files
<IfModule mod_authz_core.c>
    Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
</IfModule>
HTACCESS;
		@file_put_contents( trailingslashit( $staging_dir ) . 'index.php', "<?php // Silence is golden.\n" ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		$written = @file_put_contents( trailingslashit( $staging_dir ) . '.htaccess', $content . "\n", LOCK_EX ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		return array(
			'ok'      => false !== $written,
			'message' => false !== $written ? 'Updated staging/.htaccess.' : 'Failed writing staging/.htaccess.',
		);
	}

	/**
	 * Write no-cache & optional CORS rules inside wp-content/app-config/.htaccess.
	 *
	 * @return array{ok: bool, message: string}
	 */
	public static function sync_app_config_htaccess() {
		$dir = Masjid_PWA_Config_Store::app_config_dir();
		if ( ! wp_mkdir_p( $dir ) ) {
			return array( 'ok' => false, 'message' => 'Could not create wp-content/app-config/.' );
		}

		$settings    = Masjid_PWA_Settings::get_all();
		$cors_header = '';
		if ( ! empty( $settings['cors_enabled'] ) ) {
			$origin      = str_replace( array( "\r", "\n", '"' ), '', (string) $settings['cors_origin'] );
			$cors_header = "    Header always set Access-Control-Allow-Origin \"{$origin}\"\n"
				. "    Header always set Access-Control-Allow-Methods \"GET, OPTIONS\"\n";
		}

		$content = "# Managed by Masjid PWA Manager — Fresh JSON & CORS headers\n"
			. "<FilesMatch \"\\.json$\">\n"
			. "    <IfModule mod_headers.c>\n"
			. "        Header set Cache-Control \"no-cache, no-store, must-revalidate\"\n"
			. "        Header set Pragma \"no-cache\"\n"
			. "        Header set Expires \"0\"\n"
			. $cors_header
			. "    </IfModule>\n"
			. "</FilesMatch>\n";

		@file_put_contents( trailingslashit( $dir ) . 'index.php', "<?php // Silence is golden.\n" ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		$written = @file_put_contents( trailingslashit( $dir ) . '.htaccess', $content, LOCK_EX ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		return array(
			'ok'      => false !== $written,
			'message' => false !== $written ? 'Updated wp-content/app-config/.htaccess.' : 'Failed writing app-config/.htaccess.',
		);
	}

	/**
	 * Copy-pasteable Apache root .htaccess snippet.
	 *
	 * @return string
	 */
	public static function get_apache_snippet() {
		return '# BEGIN ' . self::MARKER . "\n"
			. implode( "\n", self::build_root_lines() ) . "\n"
			. '# END ' . self::MARKER;
	}

	/**
	 * Copy-pasteable Nginx server-block snippet for non-Apache hosts.
	 *
	 * @return string
	 */
	public static function get_nginx_snippet() {
		$settings    = Masjid_PWA_Settings::get_all();
		$prod_slug   = Masjid_PWA_Settings::sanitize_slug( $settings['prod_slug'], 'prayers-web-app' );
		$dev_slug    = Masjid_PWA_Settings::sanitize_slug( $settings['dev_slug'], 'masjid-pwa-dev' );
		$dev_enabled = ! empty( $settings['dev_enabled'] );
		$slots_abs   = wp_normalize_path( Masjid_PWA_Release_Manager::slots_dir() );
		$cors_origin = str_replace( array( "\r", "\n", '"', ';' ), '', (string) $settings['cors_origin'] );

		$out  = "# Masjid PWA Manager — Nginx configuration\n";
		$out .= "location = /{$prod_slug} { return 301 /{$prod_slug}/; }\n";
		$out .= "location ^~ /{$prod_slug}/ {\n";
		$out .= "    alias {$slots_abs}/prod/;\n";
		$out .= "    index index.html;\n";
		$out .= "    add_header X-Frame-Options \"SAMEORIGIN\" always;\n";
		$out .= "    location ~* (service_worker\\.js|version\\.js|manifest\\.json|index\\.html)$ {\n";
		$out .= "        add_header Cache-Control \"no-cache, no-store, must-revalidate\" always;\n";
		$out .= "    }\n";
		$out .= "}\n";

		if ( $dev_enabled ) {
			$out .= "\nlocation = /{$dev_slug} { return 301 /{$dev_slug}/; }\n";
			$out .= "location ^~ /{$dev_slug}/ {\n";
			$out .= "    alias {$slots_abs}/dev/;\n";
			$out .= "    index index.html;\n";
			$out .= "    add_header X-Frame-Options \"SAMEORIGIN\" always;\n";
			$out .= "    location ~* (service_worker\\.js|version\\.js|manifest\\.json|index\\.html)$ {\n";
			$out .= "        add_header Cache-Control \"no-cache, no-store, must-revalidate\" always;\n";
			$out .= "    }\n";
			$out .= "}\n";
		}

		$out .= "\nlocation ^~ /wp-content/app-config/ {\n";
		$out .= "    add_header Cache-Control \"no-cache, no-store, must-revalidate\" always;\n";
		if ( ! empty( $settings['cors_enabled'] ) ) {
			$out .= "    add_header Access-Control-Allow-Origin \"{$cors_origin}\" always;\n";
		}
		$out .= "}\n";
		$out .= "\nlocation ^~ /wp-content/uploads/masjid-pwa/backups/ { deny all; }\n";
		$out .= "location ^~ /wp-content/uploads/masjid-pwa/staging/ { deny all; }\n";

		return $out;
	}

	/**
	 * Collect server environment diagnostics for the Settings page.
	 *
	 * @return array<string, mixed>
	 */
	public static function get_diagnostics() {
		$settings    = Masjid_PWA_Settings::get_all();
		$htaccess    = ABSPATH . '.htaccess';
		$uploads     = wp_upload_dir();
		$app_cfg_dir = Masjid_PWA_Config_Store::app_config_dir();
		$legacy_prod = ABSPATH . $settings['prod_slug'];
		$legacy_dev  = ABSPATH . $settings['dev_slug'];

		$has_markers = false;
		if ( file_exists( $htaccess ) ) {
			$has_markers = false !== strpos( (string) file_get_contents( $htaccess ), '# BEGIN ' . self::MARKER );
		}

		// Detect active Daily Prayer Time plugin conflict on dpt/v1.
		$dpt_conflict = false;
		if ( function_exists( 'is_plugin_active' ) ) {
			$dpt_conflict = is_plugin_active( 'daily-prayer-time-for-mosques/daily-prayer-time.php' );
		}

		return array(
			'php_version'          => PHP_VERSION,
			'phar_available'       => class_exists( 'PharData' ),
			'zip_available'        => class_exists( 'ZipArchive' ),
			'intl_available'       => class_exists( 'IntlDateFormatter' ),
			'upload_max_filesize'  => ini_get( 'upload_max_filesize' ),
			'post_max_size'        => ini_get( 'post_max_size' ),
			'upload_max_bytes'     => wp_convert_hr_to_bytes( (string) ini_get( 'upload_max_filesize' ) ),
			'root_htaccess_exists' => file_exists( $htaccess ),
			'root_htaccess_write'  => file_exists( $htaccess ) ? is_writable( $htaccess ) : is_writable( ABSPATH ),
			'root_markers_present' => $has_markers,
			'uploads_writable'     => is_writable( $uploads['basedir'] ),
			'app_config_writable'  => is_dir( $app_cfg_dir ) ? is_writable( $app_cfg_dir ) : is_writable( WP_CONTENT_DIR ),
			'legacy_prod_dir'      => is_dir( $legacy_prod ) ? $legacy_prod : '',
			'legacy_dev_dir'       => is_dir( $legacy_dev ) ? $legacy_dev : '',
			'dpt_plugin_conflict'  => $dpt_conflict,
			'server_software'      => isset( $_SERVER['SERVER_SOFTWARE'] ) ? sanitize_text_field( wp_unslash( $_SERVER['SERVER_SOFTWARE'] ) ) : 'Unknown',
		);
	}
}
