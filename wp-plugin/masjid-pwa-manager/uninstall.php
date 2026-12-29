<?php
/**
 * Uninstall handler for Masjid PWA Manager.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

require_once plugin_dir_path( __FILE__ ) . 'includes/class-capabilities.php';
require_once plugin_dir_path( __FILE__ ) . 'includes/class-settings.php';
require_once plugin_dir_path( __FILE__ ) . 'includes/class-htaccess-manager.php';

$settings = Masjid_PWA_Settings::get_all();

// Always clean up root rewrite rules, cron hook, and custom role/capabilities.
Masjid_PWA_Htaccess_Manager::remove_root_rules();
wp_clear_scheduled_hook( 'masjid_pwa_daily_legacy_mirror' );
Masjid_PWA_Capabilities::remove_role_and_caps();

if ( ! empty( $settings['delete_data_on_uninstall'] ) ) {
	global $wpdb;
	$table = $wpdb->prefix . 'masjid_pwa_revisions';
	// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	$wpdb->query( "DROP TABLE IF EXISTS `{$table}`" );

	$like_val     = $wpdb->esc_like( '_transient_masjid_pwa_dpt_' ) . '%';
	$like_timeout = $wpdb->esc_like( '_transient_timeout_masjid_pwa_dpt_' ) . '%';
	$wpdb->query(
		$wpdb->prepare(
			"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
			$like_val,
			$like_timeout
		)
	);

	delete_option( Masjid_PWA_Settings::OPTION_KEY );
	delete_option( 'masjid_pwa_manager_db_version' );
	delete_option( 'masjid_pwa_manager_code_version' );
	delete_option( 'masjid_pwa_manager_releases_meta' );
	delete_option( 'masjid_pwa_legacy_cache_ver' );
}
