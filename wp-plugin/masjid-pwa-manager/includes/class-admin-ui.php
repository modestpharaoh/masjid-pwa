<?php
/**
 * WordPress Admin menus, AJAX handlers, and script/style enqueuing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Admin_UI {

	const NONCE_ACTION = 'masjid_pwa_admin_nonce';

	/**
	 * Register WP Admin hooks.
	 */
	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'register_menus' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue_assets' ) );

		// Release Manager AJAX actions (Admin / CAP_RELEASES).
		add_action( 'wp_ajax_masjid_pwa_upload_release', array( __CLASS__, 'ajax_upload_release' ) );
		add_action( 'wp_ajax_masjid_pwa_promote_dev', array( __CLASS__, 'ajax_promote_dev' ) );
		add_action( 'wp_ajax_masjid_pwa_rollback_slot', array( __CLASS__, 'ajax_rollback_slot' ) );
		add_action( 'wp_ajax_masjid_pwa_delete_backup', array( __CLASS__, 'ajax_delete_backup' ) );

		// Iqamah Editor AJAX actions (CAP_IQAMAH).
		add_action( 'wp_ajax_masjid_pwa_save_iqamah', array( __CLASS__, 'ajax_save_iqamah' ) );
		add_action( 'wp_ajax_masjid_pwa_preview_iqamah', array( __CLASS__, 'ajax_preview_iqamah' ) );
		add_action( 'wp_ajax_masjid_pwa_restore_iqamah', array( __CLASS__, 'ajax_restore_iqamah' ) );

		// Announcements Editor AJAX actions (CAP_NOTIFICATIONS).
		add_action( 'wp_ajax_masjid_pwa_save_notifications', array( __CLASS__, 'ajax_save_notifications' ) );
		add_action( 'wp_ajax_masjid_pwa_restore_notifications', array( __CLASS__, 'ajax_restore_notifications' ) );

		// Settings & Diagnostics AJAX actions (CAP_SETTINGS).
		add_action( 'wp_ajax_masjid_pwa_save_settings', array( __CLASS__, 'ajax_save_settings' ) );
		add_action( 'wp_ajax_masjid_pwa_sync_htaccess', array( __CLASS__, 'ajax_sync_htaccess' ) );
		add_action( 'wp_ajax_masjid_pwa_regenerate_mirror', array( __CLASS__, 'ajax_regenerate_mirror' ) );
		add_action( 'wp_ajax_masjid_pwa_test_endpoints', array( __CLASS__, 'ajax_test_endpoints' ) );
	}

	/**
	 * Register RBAC-filtered admin menus.
	 */
	public static function register_menus() {
		$can_releases = current_user_can( Masjid_PWA_Capabilities::CAP_RELEASES );
		$can_iqamah   = current_user_can( Masjid_PWA_Capabilities::CAP_IQAMAH );
		$can_notifs   = current_user_can( Masjid_PWA_Capabilities::CAP_NOTIFICATIONS );
		$can_settings = current_user_can( Masjid_PWA_Capabilities::CAP_SETTINGS );

		if ( ! $can_releases && ! $can_iqamah && ! $can_notifs && ! $can_settings ) {
			return;
		}

		// Determine first accessible screen as the top-level menu target.
		if ( $can_releases ) {
			$parent_slug = 'masjid-pwa-releases';
			$parent_cap  = Masjid_PWA_Capabilities::CAP_RELEASES;
			$parent_cb   = array( __CLASS__, 'render_releases_page' );
		} elseif ( $can_iqamah ) {
			$parent_slug = 'masjid-pwa-iqamah';
			$parent_cap  = Masjid_PWA_Capabilities::CAP_IQAMAH;
			$parent_cb   = array( __CLASS__, 'render_iqamah_page' );
		} elseif ( $can_notifs ) {
			$parent_slug = 'masjid-pwa-notifications';
			$parent_cap  = Masjid_PWA_Capabilities::CAP_NOTIFICATIONS;
			$parent_cb   = array( __CLASS__, 'render_notifications_page' );
		} else {
			$parent_slug = 'masjid-pwa-settings';
			$parent_cap  = Masjid_PWA_Capabilities::CAP_SETTINGS;
			$parent_cb   = array( __CLASS__, 'render_settings_page' );
		}

		add_menu_page(
			__( 'Masjid PWA Manager', 'masjid-pwa-manager' ),
			__( 'Masjid PWA', 'masjid-pwa-manager' ),
			$parent_cap,
			$parent_slug,
			$parent_cb,
			'dashicons-calendar-alt',
			30
		);

		if ( $can_releases ) {
			add_submenu_page(
				$parent_slug,
				__( 'PWA Releases', 'masjid-pwa-manager' ),
				__( 'PWA Releases', 'masjid-pwa-manager' ),
				Masjid_PWA_Capabilities::CAP_RELEASES,
				'masjid-pwa-releases',
				array( __CLASS__, 'render_releases_page' )
			);
		}

		if ( $can_iqamah ) {
			add_submenu_page(
				$parent_slug,
				__( 'Iqamah Schedule', 'masjid-pwa-manager' ),
				__( 'Iqamah Schedule', 'masjid-pwa-manager' ),
				Masjid_PWA_Capabilities::CAP_IQAMAH,
				'masjid-pwa-iqamah',
				array( __CLASS__, 'render_iqamah_page' )
			);
		}

		if ( $can_notifs ) {
			add_submenu_page(
				$parent_slug,
				__( 'Announcements', 'masjid-pwa-manager' ),
				__( 'Announcements', 'masjid-pwa-manager' ),
				Masjid_PWA_Capabilities::CAP_NOTIFICATIONS,
				'masjid-pwa-notifications',
				array( __CLASS__, 'render_notifications_page' )
			);
		}

		if ( $can_settings ) {
			add_submenu_page(
				$parent_slug,
				__( 'Settings & API', 'masjid-pwa-manager' ),
				__( 'Settings & API', 'masjid-pwa-manager' ),
				Masjid_PWA_Capabilities::CAP_SETTINGS,
				'masjid-pwa-settings',
				array( __CLASS__, 'render_settings_page' )
			);
		}
	}

	/**
	 * Enqueue styles and page-specific scripts only on Masjid PWA screens.
	 *
	 * @param string $hook Current WP admin hook suffix.
	 */
	public static function enqueue_assets( $hook ) {
		if ( false === strpos( $hook, 'masjid-pwa-' ) ) {
			return;
		}

		wp_enqueue_style(
			'masjid-pwa-admin',
			MASJID_PWA_URL . 'admin/css/admin.css',
			array(),
			MASJID_PWA_VERSION
		);

		$base_data = array(
			'ajaxUrl' => admin_url( 'admin-ajax.php' ),
			'nonce'   => wp_create_nonce( self::NONCE_ACTION ),
		);

		if ( false !== strpos( $hook, 'masjid-pwa-releases' ) ) {
			wp_enqueue_script( 'masjid-pwa-releases', MASJID_PWA_URL . 'admin/js/releases.js', array(), MASJID_PWA_VERSION, true );
			wp_localize_script(
				'masjid-pwa-releases',
				'masjidPwaReleases',
				array_merge(
					$base_data,
					array(
						'prod' => Masjid_PWA_Release_Manager::get_slot_info( 'prod' ),
						'dev'  => Masjid_PWA_Release_Manager::get_slot_info( 'dev' ),
					)
				)
			);
		} elseif ( false !== strpos( $hook, 'masjid-pwa-iqamah' ) ) {
			$read = Masjid_PWA_Config_Store::read( Masjid_PWA_Config_Store::TYPE_IQAMAH );
			wp_enqueue_script( 'masjid-pwa-iqamah', MASJID_PWA_URL . 'admin/js/iqamah-editor.js', array(), MASJID_PWA_VERSION, true );
			wp_localize_script(
				'masjid-pwa-iqamah',
				'masjidPwaIqamah',
				array_merge(
					$base_data,
					array(
						'rules'     => $read['data'],
						'source'    => $read['source'],
						'mtime'     => $read['mtime'],
						'publicUrl' => Masjid_PWA_Config_Store::public_url( Masjid_PWA_Config_Store::TYPE_IQAMAH ),
						'maxRules'  => (int) Masjid_PWA_Settings::get( 'max_iqamah_rules', 25 ),
						'todayIso'  => ( new DateTimeImmutable( 'now', Masjid_PWA_Prayer_Calculator::resolve_timezone() ) )->format( 'Y-m-d' ),
						'revisions' => Masjid_PWA_Config_Store::list_revisions( Masjid_PWA_Config_Store::TYPE_IQAMAH ),
					)
				)
			);
		} elseif ( false !== strpos( $hook, 'masjid-pwa-notifications' ) ) {
			$read = Masjid_PWA_Config_Store::read( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS );
			wp_enqueue_script( 'masjid-pwa-notifications', MASJID_PWA_URL . 'admin/js/notifications-editor.js', array(), MASJID_PWA_VERSION, true );
			wp_localize_script(
				'masjid-pwa-notifications',
				'masjidPwaNotifications',
				array_merge(
					$base_data,
					array(
						'items'     => $read['data'],
						'source'    => $read['source'],
						'mtime'     => $read['mtime'],
						'publicUrl' => Masjid_PWA_Config_Store::public_url( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS ),
						'maxItems'  => (int) Masjid_PWA_Settings::get( 'max_notifications', 30 ),
						'todayIso'  => ( new DateTimeImmutable( 'now', Masjid_PWA_Prayer_Calculator::resolve_timezone() ) )->format( 'Y-m-d' ),
						'revisions' => Masjid_PWA_Config_Store::list_revisions( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS ),
					)
				)
			);
		} elseif ( false !== strpos( $hook, 'masjid-pwa-settings' ) ) {
			wp_enqueue_script( 'masjid-pwa-settings', MASJID_PWA_URL . 'admin/js/settings.js', array(), MASJID_PWA_VERSION, true );
			wp_localize_script(
				'masjid-pwa-settings',
				'masjidPwaSettings',
				array_merge(
					$base_data,
					array(
						'restBase' => rest_url( 'dpt/v1/prayertime' ),
					)
				)
			);
		}
	}

	/**
	 * Render Releases view.
	 */
	public static function render_releases_page() {
		if ( ! current_user_can( Masjid_PWA_Capabilities::CAP_RELEASES ) ) {
			wp_die( esc_html__( 'You do not have permission to manage PWA releases.', 'masjid-pwa-manager' ) );
		}
		require MASJID_PWA_DIR . 'admin/views/page-releases.php';
	}

	/**
	 * Render Iqamah Schedule view.
	 */
	public static function render_iqamah_page() {
		if ( ! current_user_can( Masjid_PWA_Capabilities::CAP_IQAMAH ) ) {
			wp_die( esc_html__( 'You do not have permission to manage the Iqamah schedule.', 'masjid-pwa-manager' ) );
		}
		require MASJID_PWA_DIR . 'admin/views/page-iqamah.php';
	}

	/**
	 * Render Announcements view.
	 */
	public static function render_notifications_page() {
		if ( ! current_user_can( Masjid_PWA_Capabilities::CAP_NOTIFICATIONS ) ) {
			wp_die( esc_html__( 'You do not have permission to manage announcements.', 'masjid-pwa-manager' ) );
		}
		require MASJID_PWA_DIR . 'admin/views/page-notifications.php';
	}

	/**
	 * Render Settings & API view.
	 */
	public static function render_settings_page() {
		if ( ! current_user_can( Masjid_PWA_Capabilities::CAP_SETTINGS ) ) {
			wp_die( esc_html__( 'You do not have permission to manage plugin settings.', 'masjid-pwa-manager' ) );
		}
		require MASJID_PWA_DIR . 'admin/views/page-settings.php';
	}

	/**
	 * Verify AJAX nonce and required capability.
	 *
	 * @param string $capability Required capability.
	 */
	private static function verify_ajax( $capability ) {
		check_ajax_referer( self::NONCE_ACTION, 'nonce' );
		if ( ! current_user_can( $capability ) ) {
			wp_send_json_error( array( 'message' => __( 'Permission denied.', 'masjid-pwa-manager' ) ), 403 );
		}
	}

	/**
	 * AJAX: Upload .tar.gz / .zip PWA release to prod or dev slot.
	 */
	public static function ajax_upload_release() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_RELEASES );
		$slot = isset( $_POST['slot'] ) ? sanitize_key( wp_unslash( $_POST['slot'] ) ) : 'dev';
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$file = $_FILES['archive'] ?? null;
		$res  = Masjid_PWA_Release_Manager::deploy_uploaded_archive( $slot, $file );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Promote Dev slot to Production.
	 */
	public static function ajax_promote_dev() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_RELEASES );
		$res = Masjid_PWA_Release_Manager::promote_dev_to_prod();
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Roll back slot to a backup.
	 */
	public static function ajax_rollback_slot() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_RELEASES );
		$slot      = isset( $_POST['slot'] ) ? sanitize_key( wp_unslash( $_POST['slot'] ) ) : 'prod';
		$backup_id = isset( $_POST['backup_id'] ) ? sanitize_text_field( wp_unslash( $_POST['backup_id'] ) ) : '';
		$res       = Masjid_PWA_Release_Manager::rollback( $slot, $backup_id );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Delete a saved backup.
	 */
	public static function ajax_delete_backup() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_RELEASES );
		$slot      = isset( $_POST['slot'] ) ? sanitize_key( wp_unslash( $_POST['slot'] ) ) : 'prod';
		$backup_id = isset( $_POST['backup_id'] ) ? sanitize_text_field( wp_unslash( $_POST['backup_id'] ) ) : '';
		$res       = Masjid_PWA_Release_Manager::delete_backup( $slot, $backup_id );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( array( 'info' => Masjid_PWA_Release_Manager::get_slot_info( $slot ) ) );
	}

	/**
	 * AJAX: Save iqamah-settings.json.
	 */
	public static function ajax_save_iqamah() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_IQAMAH );
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$raw_json = isset( $_POST['payload'] ) ? wp_unslash( $_POST['payload'] ) : '';
		$summary  = isset( $_POST['summary'] ) ? sanitize_text_field( wp_unslash( $_POST['summary'] ) ) : '';
		$res      = Masjid_PWA_Config_Store::save( Masjid_PWA_Config_Store::TYPE_IQAMAH, $raw_json, $summary );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Live date prayer preview using unsaved Iqamah rules.
	 */
	public static function ajax_preview_iqamah() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_IQAMAH );
		$date_str = isset( $_POST['date'] ) ? sanitize_text_field( wp_unslash( $_POST['date'] ) ) : '';
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$raw_json = isset( $_POST['payload'] ) ? (string) wp_unslash( $_POST['payload'] ) : '';
		if ( strlen( $raw_json ) > Masjid_PWA_Config_Store::MAX_JSON_BYTES ) {
			wp_send_json_error( array( 'message' => __( 'JSON payload exceeds the 256 KB safety limit.', 'masjid-pwa-manager' ) ), 400 );
		}

		$decoded = json_decode( $raw_json, true, 16 );
		if ( JSON_ERROR_NONE !== json_last_error() ) {
			wp_send_json_error( array( 'message' => 'Invalid JSON: ' . json_last_error_msg() ), 400 );
		}
		$validated = Masjid_PWA_Config_Store::validate_and_sanitize_iqamah( $decoded );
		if ( is_wp_error( $validated ) ) {
			wp_send_json_error( array( 'message' => $validated->get_error_message() ), 400 );
		}

		$tz = Masjid_PWA_Prayer_Calculator::resolve_timezone();
		if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $date_str ) ) {
			$dt = DateTimeImmutable::createFromFormat( 'Y-m-d H:i:s', $date_str . ' 12:00:00', $tz );
		} else {
			$dt = new DateTimeImmutable( 'now', $tz );
		}
		if ( ! $dt ) {
			wp_send_json_error( array( 'message' => __( 'Invalid preview date.', 'masjid-pwa-manager' ) ), 400 );
		}

		$schedule = Masjid_PWA_Prayer_Calculator::load_schedule();
		if ( is_wp_error( $schedule ) ) {
			wp_send_json_error( array( 'message' => $schedule->get_error_message() ), 400 );
		}

		$isha_offset = Masjid_PWA_Prayer_Calculator::resolve_isha_maghrib_offset();
		$day_data    = Masjid_PWA_Prayer_Calculator::get_day_data( $dt, $schedule, $validated, $isha_offset );
		if ( ! $day_data ) {
			wp_send_json_error( array( 'message' => __( 'Date not found in prayers-schedule.json.', 'masjid-pwa-manager' ) ), 400 );
		}
		$day_data['timezone'] = $tz->getName();
		wp_send_json_success( $day_data );
	}

	/**
	 * AJAX: Restore iqamah revision.
	 */
	public static function ajax_restore_iqamah() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_IQAMAH );
		$rev_id = isset( $_POST['revision_id'] ) ? absint( $_POST['revision_id'] ) : 0;
		$res    = Masjid_PWA_Config_Store::restore_revision( Masjid_PWA_Config_Store::TYPE_IQAMAH, $rev_id );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Save notifications.json.
	 */
	public static function ajax_save_notifications() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_NOTIFICATIONS );
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$raw_json = isset( $_POST['payload'] ) ? wp_unslash( $_POST['payload'] ) : '';
		$summary  = isset( $_POST['summary'] ) ? sanitize_text_field( wp_unslash( $_POST['summary'] ) ) : '';
		$res      = Masjid_PWA_Config_Store::save( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS, $raw_json, $summary );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Restore notifications revision.
	 */
	public static function ajax_restore_notifications() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_NOTIFICATIONS );
		$rev_id = isset( $_POST['revision_id'] ) ? absint( $_POST['revision_id'] ) : 0;
		$res    = Masjid_PWA_Config_Store::restore_revision( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS, $rev_id );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Save plugin settings & role permission matrix.
	 */
	public static function ajax_save_settings() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_SETTINGS );

		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$raw_settings_str = isset( $_POST['settings'] ) ? (string) wp_unslash( $_POST['settings'] ) : '';
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$raw_roles_str    = isset( $_POST['roles'] ) ? (string) wp_unslash( $_POST['roles'] ) : '';
		if ( strlen( $raw_settings_str ) > 65536 || strlen( $raw_roles_str ) > 65536 ) {
			wp_send_json_error( array( 'message' => __( 'Settings payload too large.', 'masjid-pwa-manager' ) ), 400 );
		}
		$settings_raw = '' !== $raw_settings_str ? json_decode( $raw_settings_str, true, 8 ) : array();
		$roles_raw    = '' !== $raw_roles_str ? json_decode( $raw_roles_str, true, 8 ) : null;

		$saved = Masjid_PWA_Settings::save( is_array( $settings_raw ) ? $settings_raw : array() );
		if ( is_wp_error( $saved ) ) {
			wp_send_json_error( array( 'message' => $saved->get_error_message() ), 400 );
		}

		if ( is_array( $roles_raw ) ) {
			Masjid_PWA_Capabilities::update_role_matrix( $roles_raw );
		}

		$ht_sync = Masjid_PWA_Htaccess_Manager::sync_all();
		Masjid_PWA_Legacy_Rest_API::on_data_changed();
		if ( ! empty( $saved['legacy_static_mirror'] ) ) {
			Masjid_PWA_Legacy_Rest_API::schedule_cron();
		} else {
			Masjid_PWA_Legacy_Rest_API::unschedule_cron();
		}

		wp_send_json_success(
			array(
				'settings' => $saved,
				'htaccess' => $ht_sync,
				'apache'   => Masjid_PWA_Htaccess_Manager::get_apache_snippet(),
				'nginx'    => Masjid_PWA_Htaccess_Manager::get_nginx_snippet(),
				'prodUrl'  => Masjid_PWA_Settings::slot_url( 'prod' ),
				'devUrl'   => Masjid_PWA_Settings::slot_url( 'dev' ),
			)
		);
	}

	/**
	 * AJAX: Force re-sync .htaccess files.
	 */
	public static function ajax_sync_htaccess() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_SETTINGS );
		$res = Masjid_PWA_Htaccess_Manager::sync_all();
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Force regenerate static legacy JSON mirror.
	 */
	public static function ajax_regenerate_mirror() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_SETTINGS );
		$res = Masjid_PWA_Legacy_Rest_API::write_static_mirror_if_enabled( true );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 400 );
		}
		wp_send_json_success( $res );
	}

	/**
	 * AJAX: Live HTTP self-test for Prod/Dev PWAs, app-config JSONs, and Legacy REST API.
	 */
	public static function ajax_test_endpoints() {
		self::verify_ajax( Masjid_PWA_Capabilities::CAP_SETTINGS );
		$settings = Masjid_PWA_Settings::get_all();

		$targets = array(
			'Prod PWA (version.js)'      => Masjid_PWA_Settings::slot_url( 'prod' ) . 'version.js',
			'Iqamah JSON'                => Masjid_PWA_Config_Store::public_url( Masjid_PWA_Config_Store::TYPE_IQAMAH ),
			'Notifications JSON'         => Masjid_PWA_Config_Store::public_url( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS ),
			'Legacy API (?filter=today)' => add_query_arg( 'filter', 'today', rest_url( 'dpt/v1/prayertime' ) ),
		);
		if ( ! empty( $settings['dev_enabled'] ) ) {
			$targets['Dev PWA (version.js)'] = Masjid_PWA_Settings::slot_url( 'dev' ) . 'version.js';
		}

		$results = array();
		foreach ( $targets as $label => $url ) {
			$resp = wp_safe_remote_get(
				$url,
				array(
					'timeout'     => 4,
					'redirection' => 1,
					'sslverify'   => apply_filters( 'https_local_ssl_verify', false ),
				)
			);
			if ( is_wp_error( $resp ) ) {
				$results[] = array(
					'label'   => $label,
					'url'     => $url,
					'ok'      => false,
					'status'  => 'ERR',
					'detail'  => $resp->get_error_message(),
				);
			} else {
				$code      = (int) wp_remote_retrieve_response_code( $resp );
				$cc        = (string) wp_remote_retrieve_header( $resp, 'cache-control' );
				$cors      = (string) wp_remote_retrieve_header( $resp, 'access-control-allow-origin' );
				$results[] = array(
					'label'  => $label,
					'url'    => $url,
					'ok'     => ( $code >= 200 && $code < 300 ),
					'status' => $code,
					'detail' => trim( ( $cc ? "Cache-Control: {$cc}" : '' ) . ( $cors ? " | CORS: {$cors}" : '' ) ),
				);
			}
		}

		wp_send_json_success( array( 'results' => $results ) );
	}
}
