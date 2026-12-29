<?php
/**
 * Native WordPress REST API for /wp-json/dpt/v1/prayertime
 * plus optional static JSON mirror under wp-content/legacy-prayer-api/prayertime/.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Legacy_Rest_API {

	const CRON_HOOK        = 'masjid_pwa_daily_legacy_mirror';
	const CACHE_VER_OPTION = 'masjid_pwa_legacy_cache_ver';

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
		add_action( self::CRON_HOOK, array( __CLASS__, 'write_static_mirror_if_enabled' ) );
	}

	/**
	 * Register /wp-json/dpt/v1/prayertime endpoint when enabled in Settings.
	 */
	public static function register_routes() {
		if ( ! Masjid_PWA_Settings::get( 'legacy_api_enabled', true ) ) {
			return;
		}

		register_rest_route(
			'dpt/v1',
			'/prayertime',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'handle_prayertime' ),
				'permission_callback' => '__return_true',
				'args'                => array(
					'filter' => array(
						'type'              => 'string',
						'default'           => 'today',
						'sanitize_callback' => 'sanitize_key',
					),
					'year'   => array(
						'type'              => 'integer',
						'required'          => false,
						'sanitize_callback' => 'absint',
					),
					'month'  => array(
						'type'              => 'integer',
						'required'          => false,
						'sanitize_callback' => 'absint',
					),
					'date'   => array(
						'type'              => 'string',
						'required'          => false,
						'sanitize_callback' => 'sanitize_text_field',
					),
				),
			)
		);
	}

	/**
	 * Handle GET /wp-json/dpt/v1/prayertime.
	 *
	 * @param WP_REST_Request $request REST request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function handle_prayertime( WP_REST_Request $request ) {
		$filter = strtolower( (string) $request->get_param( 'filter' ) );
		if ( '' === $filter ) {
			$filter = 'today';
		}

		$year   = $request->get_param( 'year' );
		$month  = $request->get_param( 'month' );
		$date   = trim( (string) $request->get_param( 'date' ) );
		$tz     = Masjid_PWA_Prayer_Calculator::resolve_timezone();
		$now    = new DateTimeImmutable( 'now', $tz );
		$cver   = self::cache_version();

		$cache_max_age = 60;

		$YearNow = (int) $now->format( 'Y' );
		$min_yr  = $YearNow - 1;
		$max_yr  = $YearNow + 2;

		if ( 'day' === $filter && '' !== $date ) {
			if ( ! preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $date, $dm ) || ! checkdate( (int) $dm[2], (int) $dm[3], (int) $dm[1] ) ) {
				return new WP_Error( 'invalid_date', __( 'Parameter "date" must be a valid YYYY-MM-DD calendar date.', 'masjid-pwa-manager' ), array( 'status' => 400 ) );
			}
			$dy = (int) $dm[1];
			if ( $dy < $min_yr || $dy > $max_yr ) {
				return new WP_Error( 'year_out_of_range', sprintf( __( 'Year must be between %1$d and %2$d.', 'masjid-pwa-manager' ), $min_yr, $max_yr ), array( 'status' => 400 ) );
			}
			$target_dt = DateTimeImmutable::createFromFormat( 'Y-m-d H:i:s', $date . ' 12:00:00', $tz );
			if ( ! $target_dt ) {
				return new WP_Error( 'invalid_date', __( 'Invalid calendar date.', 'masjid-pwa-manager' ), array( 'status' => 400 ) );
			}
			$payload = Masjid_PWA_Prayer_Calculator::build_today_payload( $target_dt );
		} elseif ( 'month' === $filter ) {
			$y = ( null !== $year && '' !== (string) $year && 0 !== (int) $year ) ? (int) $year : $YearNow;
			$m = ( null !== $month && '' !== (string) $month && 0 !== (int) $month ) ? (int) $month : (int) $now->format( 'n' );
			if ( $y < $min_yr || $y > $max_yr || $m < 1 || $m > 12 ) {
				return new WP_Error(
					'range_error',
					sprintf( __( 'Month must be 1..12 and year between %1$d and %2$d.', 'masjid-pwa-manager' ), $min_yr, $max_yr ),
					array( 'status' => 400 )
				);
			}
			$tkey          = sprintf( 'masjid_pwa_dpt_m_%s_%04d_%02d', $cver, $y, $m );
			$payload       = get_transient( $tkey );
			$cache_max_age = 3600;
			if ( false === $payload ) {
				$payload = Masjid_PWA_Prayer_Calculator::build_month_payload( $y, $m );
				if ( ! is_wp_error( $payload ) ) {
					set_transient( $tkey, $payload, 12 * HOUR_IN_SECONDS );
				}
			}
		} elseif ( 'year' === $filter ) {
			$y = ( null !== $year && '' !== (string) $year && 0 !== (int) $year ) ? (int) $year : $YearNow;
			if ( $y < $min_yr || $y > $max_yr ) {
				return new WP_Error(
					'year_out_of_range',
					sprintf( __( 'Year must be between %1$d and %2$d.', 'masjid-pwa-manager' ), $min_yr, $max_yr ),
					array( 'status' => 400 )
				);
			}
			$tkey          = sprintf( 'masjid_pwa_dpt_y_%s_%04d', $cver, $y );
			$payload       = get_transient( $tkey );
			$cache_max_age = 3600;
			if ( false === $payload ) {
				$payload = Masjid_PWA_Prayer_Calculator::build_year_payload( $y );
				if ( ! is_wp_error( $payload ) ) {
					set_transient( $tkey, $payload, 12 * HOUR_IN_SECONDS );
				}
			}
		} elseif ( 'today' === $filter ) {
			$payload = Masjid_PWA_Prayer_Calculator::build_today_payload( $now );
		} else {
			return new WP_Error(
				'invalid_filter',
				__( 'Unsupported filter. Use filter=today, filter=month, filter=year, or filter=day&date=YYYY-MM-DD.', 'masjid-pwa-manager' ),
				array( 'status' => 400 )
			);
		}

		if ( is_wp_error( $payload ) ) {
			return new WP_Error( $payload->get_error_code(), $payload->get_error_message(), array( 'status' => 503 ) );
		}

		$response = new WP_REST_Response( $payload, 200 );
		$response->header( 'Cache-Control', 'public, max-age=' . $cache_max_age );
		if ( Masjid_PWA_Settings::get( 'cors_enabled', true ) ) {
			$origin = str_replace( array( "\r", "\n" ), '', (string) Masjid_PWA_Settings::get( 'cors_origin', '*' ) );
			$response->header( 'Access-Control-Allow-Origin', $origin );
		}
		return $response;
	}

	/**
	 * Current cache version salt (bumped whenever Prod PWA or Iqamah settings change).
	 *
	 * @return string
	 */
	private static function cache_version() {
		$ver = get_option( self::CACHE_VER_OPTION, '' );
		if ( '' === $ver ) {
			$ver = substr( md5( (string) time() ), 0, 8 );
			update_option( self::CACHE_VER_OPTION, $ver, false );
		}
		return (string) $ver;
	}

	/**
	 * Invalidate transients and refresh static mirror when Prod PWA or Iqamah changes.
	 */
	public static function on_data_changed() {
		global $wpdb;
		// Purge old DB transients immediately so wp_options never accumulates stale year/month payloads.
		$like_val     = $wpdb->esc_like( '_transient_masjid_pwa_dpt_' ) . '%';
		$like_timeout = $wpdb->esc_like( '_transient_timeout_masjid_pwa_dpt_' ) . '%';
		$wpdb->query(
			$wpdb->prepare(
				"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
				$like_val,
				$like_timeout
			)
		);
		update_option( self::CACHE_VER_OPTION, substr( md5( uniqid( '', true ) ), 0, 8 ), false );
		self::write_static_mirror_if_enabled();
	}

	/**
	 * Directory for optional static JSON mirror (wp-content/legacy-prayer-api/prayertime/).
	 *
	 * @return string
	 */
	public static function static_mirror_dir() {
		return trailingslashit( wp_normalize_path( WP_CONTENT_DIR ) ) . 'legacy-prayer-api/prayertime';
	}

	/**
	 * Write static today.json, month.json, and year.json if mirror toggle is enabled.
	 *
	 * @param bool $force Write even if toggle is off (for manual test button).
	 * @return array<string, mixed>|WP_Error
	 */
	public static function write_static_mirror_if_enabled( $force = false ) {
		if ( ! $force && ! Masjid_PWA_Settings::get( 'legacy_static_mirror', false ) ) {
			return array( 'skipped' => true );
		}

		$today = Masjid_PWA_Prayer_Calculator::build_today_payload();
		if ( is_wp_error( $today ) ) {
			return $today;
		}
		$month = Masjid_PWA_Prayer_Calculator::build_month_payload();
		if ( is_wp_error( $month ) ) {
			return $month;
		}
		$year = Masjid_PWA_Prayer_Calculator::build_year_payload();
		if ( is_wp_error( $year ) ) {
			return $year;
		}

		$dir = self::static_mirror_dir();
		if ( ! wp_mkdir_p( $dir ) ) {
			return new WP_Error( 'mirror_mkdir', __( 'Could not create wp-content/legacy-prayer-api/prayertime/.', 'masjid-pwa-manager' ) );
		}

		$files = array(
			'today.json' => $today,
			'month.json' => $month,
			'year.json'  => $year,
		);
		$written = array();
		foreach ( $files as $name => $payload ) {
			$dest = trailingslashit( $dir ) . $name;
			$tmp  = $dest . '.tmp-' . wp_generate_password( 6, false, false );
			$json = wp_json_encode( $payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) . "\n";
			if ( false !== @file_put_contents( $tmp, $json, LOCK_EX ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				@chmod( $tmp, 0644 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				@rename( $tmp, $dest ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				$written[] = $name;
			}
		}

		return array(
			'written' => $written,
			'dir'     => $dir,
			'mtime'   => gmdate( 'Y-m-d H:i:s' ) . ' UTC',
		);
	}

	/**
	 * Schedule daily WP-Cron event for static mirror refresh.
	 */
	public static function schedule_cron() {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			// Run shortly after midnight in masjid timezone every day.
			$tz       = Masjid_PWA_Prayer_Calculator::resolve_timezone();
			$tomorrow = ( new DateTimeImmutable( 'tomorrow 00:05:00', $tz ) )->getTimestamp();
			wp_schedule_event( $tomorrow, 'daily', self::CRON_HOOK );
		}
	}

	/**
	 * Unschedule daily WP-Cron event.
	 */
	public static function unschedule_cron() {
		wp_clear_scheduled_hook( self::CRON_HOOK );
	}
}
