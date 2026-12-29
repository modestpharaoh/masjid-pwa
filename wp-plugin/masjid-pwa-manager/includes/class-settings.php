<?php
/**
 * Plugin settings storage and validation for Masjid PWA Manager.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Settings {

	const OPTION_KEY = 'masjid_pwa_manager_settings';

	/**
	 * Reserved root URL slugs that must never be hijacked.
	 *
	 * @return string[]
	 */
	public static function reserved_slugs() {
		return array(
			'wp-admin',
			'wp-content',
			'wp-includes',
			'wp-json',
			'wp-login',
			'xmlrpc',
			'feed',
			'comments',
			'search',
			'author',
			'category',
			'tag',
			'page',
		);
	}

	/**
	 * Default white-label settings.
	 *
	 * @return array<string, mixed>
	 */
	public static function defaults() {
		return array(
			'prod_slug'                => 'prayers-web-app',
			'dev_slug'                 => 'masjid-pwa-dev',
			'dev_enabled'              => true,
			'backup_retention'         => 5,
			'cors_enabled'             => true,
			'cors_origin'              => '*',
			'legacy_api_enabled'       => true,
			'legacy_static_mirror'     => false,
			'timezone_override'        => '',
			'isha_maghrib_offset'      => 10,
			'max_iqamah_rules'         => 25,
			'max_notifications'        => 30,
			'delete_data_on_uninstall' => false,
		);
	}

	/**
	 * Populate defaults if missing.
	 */
	public static function ensure_defaults() {
		if ( false === get_option( self::OPTION_KEY, false ) ) {
			add_option( self::OPTION_KEY, self::defaults(), '', false );
		}
	}

	/**
	 * Get all settings merged with defaults.
	 *
	 * @return array<string, mixed>
	 */
	public static function get_all() {
		$saved = get_option( self::OPTION_KEY, array() );
		if ( ! is_array( $saved ) ) {
			$saved = array();
		}
		return array_merge( self::defaults(), $saved );
	}

	/**
	 * Get a single setting value.
	 *
	 * @param string $key     Setting key.
	 * @param mixed  $default Fallback if missing.
	 * @return mixed
	 */
	public static function get( $key, $default = null ) {
		$all = self::get_all();
		return array_key_exists( $key, $all ) ? $all[ $key ] : $default;
	}

	/**
	 * Sanitize a URL slug (letters, digits, hyphens only).
	 *
	 * @param string $raw      Input slug.
	 * @param string $fallback Fallback slug if invalid.
	 * @return string
	 */
	public static function sanitize_slug( $raw, $fallback ) {
		$slug = strtolower( trim( (string) $raw, " \t\n\r\0\x0B/" ) );
		$slug = preg_replace( '/[^a-z0-9\-]/', '-', $slug );
		$slug = preg_replace( '/-+/', '-', (string) $slug );
		$slug = trim( (string) $slug, '-' );

		if ( '' === $slug || in_array( $slug, self::reserved_slugs(), true ) ) {
			return $fallback;
		}
		return $slug;
	}

	/**
	 * Validate and persist settings.
	 *
	 * @param array<string, mixed> $input Raw settings array.
	 * @return array<string, mixed>|WP_Error
	 */
	public static function save( $input ) {
		$defaults  = self::defaults();
		$prod_slug = self::sanitize_slug( $input['prod_slug'] ?? $defaults['prod_slug'], $defaults['prod_slug'] );
		$dev_slug  = self::sanitize_slug( $input['dev_slug'] ?? $defaults['dev_slug'], $defaults['dev_slug'] );

		if ( $prod_slug === $dev_slug ) {
			return new WP_Error(
				'duplicate_slug',
				__( 'Production URL slug and Development URL slug must be different.', 'masjid-pwa-manager' )
			);
		}

		$tz = trim( sanitize_text_field( (string) ( $input['timezone_override'] ?? '' ) ) );
		if ( '' !== $tz && ! in_array( $tz, timezone_identifiers_list(), true ) ) {
			return new WP_Error(
				'invalid_timezone',
				sprintf(
					/* translators: %s: timezone string */
					__( 'Invalid timezone identifier: %s', 'masjid-pwa-manager' ),
					$tz
				)
			);
		}

		$cors_origin = trim( sanitize_text_field( (string) ( $input['cors_origin'] ?? '*' ) ) );
		if ( '' === $cors_origin ) {
			$cors_origin = '*';
		} elseif ( '*' !== $cors_origin && ! preg_match( '#^https?://[a-zA-Z0-9.\-:]+$#', $cors_origin ) ) {
			return new WP_Error(
				'invalid_cors',
				__( 'CORS Origin must be * or a valid origin like https://example.com', 'masjid-pwa-manager' )
			);
		}

		$clean = array(
			'prod_slug'                => $prod_slug,
			'dev_slug'                 => $dev_slug,
			'dev_enabled'              => ! empty( $input['dev_enabled'] ),
			'backup_retention'         => max( 1, min( 20, absint( $input['backup_retention'] ?? 5 ) ) ),
			'cors_enabled'             => ! empty( $input['cors_enabled'] ),
			'cors_origin'              => $cors_origin,
			'legacy_api_enabled'       => ! empty( $input['legacy_api_enabled'] ),
			'legacy_static_mirror'     => ! empty( $input['legacy_static_mirror'] ),
			'timezone_override'        => $tz,
			'isha_maghrib_offset'      => max( 0, min( 60, absint( $input['isha_maghrib_offset'] ?? 10 ) ) ),
			'max_iqamah_rules'         => max( 5, min( 100, absint( $input['max_iqamah_rules'] ?? 25 ) ) ),
			'max_notifications'        => max( 5, min( 100, absint( $input['max_notifications'] ?? 30 ) ) ),
			'delete_data_on_uninstall' => ! empty( $input['delete_data_on_uninstall'] ),
		);

		update_option( self::OPTION_KEY, $clean, false );
		return $clean;
	}

	/**
	 * Public URL for a slot ('prod' or 'dev').
	 *
	 * @param string $slot 'prod' or 'dev'.
	 * @return string
	 */
	public static function slot_url( $slot ) {
		$key  = ( 'dev' === $slot ) ? 'dev_slug' : 'prod_slug';
		$slug = self::get( $key, 'prayers-web-app' );
		return trailingslashit( home_url( '/' . ltrim( $slug, '/' ) ) );
	}
}
