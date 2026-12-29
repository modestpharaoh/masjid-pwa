<?php
/**
 * Plugin Name:       Masjid PWA Manager
 * Plugin URI:        https://github.com/modestpharaoh/masjid-pwa
 * Description:       White-label manager for Masjid PWA Prod/Dev deployments, Iqamah schedules, Announcements (wp-content/app-config/), native /wp-json/dpt/v1/prayertime API, RBAC delegation, and zero-code page embeds.
 * Version:           1.0.3
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Masjid PWA Contributors
 * License:           MIT
 * Text Domain:       masjid-pwa-manager
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'MASJID_PWA_VERSION', '1.0.3' );
define( 'MASJID_PWA_DB_VERSION', '1.0.0' );
define( 'MASJID_PWA_FILE', __FILE__ );
define( 'MASJID_PWA_DIR', plugin_dir_path( __FILE__ ) );
define( 'MASJID_PWA_URL', plugin_dir_url( __FILE__ ) );

require_once MASJID_PWA_DIR . 'includes/class-capabilities.php';
require_once MASJID_PWA_DIR . 'includes/class-settings.php';
require_once MASJID_PWA_DIR . 'includes/class-htaccess-manager.php';
require_once MASJID_PWA_DIR . 'includes/class-release-manager.php';
require_once MASJID_PWA_DIR . 'includes/class-config-store.php';
require_once MASJID_PWA_DIR . 'includes/class-prayer-calculator.php';
require_once MASJID_PWA_DIR . 'includes/class-legacy-rest-api.php';
require_once MASJID_PWA_DIR . 'includes/class-shortcodes.php';
require_once MASJID_PWA_DIR . 'includes/class-admin-ui.php';

/**
 * Plugin activation routine.
 */
function masjid_pwa_manager_activate() {
	Masjid_PWA_Capabilities::register_role_and_caps();
	Masjid_PWA_Settings::ensure_defaults();
	Masjid_PWA_Config_Store::create_table();
	Masjid_PWA_Release_Manager::ensure_directories();
	Masjid_PWA_Config_Store::ensure_app_config_dir();
	Masjid_PWA_Htaccess_Manager::sync_all();
	Masjid_PWA_Legacy_Rest_API::schedule_cron();
	flush_rewrite_rules();
}
register_activation_hook( __FILE__, 'masjid_pwa_manager_activate' );

/**
 * Plugin deactivation routine.
 */
function masjid_pwa_manager_deactivate() {
	Masjid_PWA_Legacy_Rest_API::unschedule_cron();
	Masjid_PWA_Htaccess_Manager::remove_root_rules();
	flush_rewrite_rules();
}
register_deactivation_hook( __FILE__, 'masjid_pwa_manager_deactivate' );

/**
 * Bootstrap plugin components.
 */
function masjid_pwa_manager_boot() {
	Masjid_PWA_Legacy_Rest_API::init();
	Masjid_PWA_Shortcodes::init();

	if ( is_admin() ) {
		// Run upgrade checks only in WP Admin so frontend visitors pay zero extra queries.
		if ( get_option( 'masjid_pwa_manager_db_version' ) !== MASJID_PWA_DB_VERSION ) {
			Masjid_PWA_Capabilities::register_role_and_caps();
			Masjid_PWA_Config_Store::create_table();
		}
		if ( get_option( 'masjid_pwa_manager_code_version' ) !== MASJID_PWA_VERSION ) {
			Masjid_PWA_Htaccess_Manager::sync_all();
			update_option( 'masjid_pwa_manager_code_version', MASJID_PWA_VERSION, true );
		}

		Masjid_PWA_Admin_UI::init();
	}
}
add_action( 'plugins_loaded', 'masjid_pwa_manager_boot' );
