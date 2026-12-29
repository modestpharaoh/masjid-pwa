<?php
/**
 * Role-Based Access Control (RBAC) for Masjid PWA Manager.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Capabilities {

	const CAP_IQAMAH        = 'masjid_pwa_manage_iqamah';
	const CAP_NOTIFICATIONS = 'masjid_pwa_manage_notifications';
	const CAP_RELEASES      = 'masjid_pwa_manage_releases';
	const CAP_SETTINGS      = 'masjid_pwa_manage_settings';

	const ROLE_MANAGER = 'masjid_schedule_manager';

	/**
	 * All custom plugin capabilities.
	 *
	 * @return string[]
	 */
	public static function all_caps() {
		return array(
			self::CAP_IQAMAH,
			self::CAP_NOTIFICATIONS,
			self::CAP_RELEASES,
			self::CAP_SETTINGS,
		);
	}

	/**
	 * Delegatable capabilities configurable in the Settings permission matrix.
	 *
	 * @return array<string, string>
	 */
	public static function delegatable_caps() {
		return array(
			self::CAP_IQAMAH        => __( 'Manage Iqamah Schedule', 'masjid-pwa-manager' ),
			self::CAP_NOTIFICATIONS => __( 'Manage Announcements', 'masjid-pwa-manager' ),
			self::CAP_RELEASES      => __( 'Upload & Promote PWA Releases', 'masjid-pwa-manager' ),
		);
	}

	/**
	 * Register custom role and attach capabilities on activation.
	 */
	public static function register_role_and_caps() {
		$admin = get_role( 'administrator' );
		if ( $admin ) {
			foreach ( self::all_caps() as $cap ) {
				$admin->add_cap( $cap );
			}
		}

		$manager = get_role( self::ROLE_MANAGER );
		if ( ! $manager ) {
			add_role(
				self::ROLE_MANAGER,
				__( 'Masjid Schedule Manager', 'masjid-pwa-manager' ),
				array(
					'read'                  => true,
					self::CAP_IQAMAH        => true,
					self::CAP_NOTIFICATIONS => true,
				)
			);
		} else {
			$manager->add_cap( 'read' );
			$manager->add_cap( self::CAP_IQAMAH );
			$manager->add_cap( self::CAP_NOTIFICATIONS );
		}
	}

	/**
	 * Cleanly remove custom role and capabilities on uninstall.
	 */
	public static function remove_role_and_caps() {
		global $wp_roles;
		if ( ! isset( $wp_roles ) ) {
			$wp_roles = new WP_Roles();
		}
		foreach ( array_keys( $wp_roles->roles ) as $role_slug ) {
			$role = get_role( $role_slug );
			if ( ! $role ) {
				continue;
			}
			foreach ( self::all_caps() as $cap ) {
				$role->remove_cap( $cap );
			}
		}
		remove_role( self::ROLE_MANAGER );
	}

	/**
	 * Return editable WordPress roles and their granted delegatable capabilities.
	 *
	 * @return array<string, array<string, mixed>>
	 */
	public static function get_role_matrix() {
		$editable = get_editable_roles();
		$matrix   = array();

		foreach ( $editable as $slug => $details ) {
			if ( 'administrator' === $slug ) {
				continue;
			}
			$role_obj = get_role( $slug );
			if ( ! $role_obj ) {
				continue;
			}
			$caps = array();
			foreach ( array_keys( self::delegatable_caps() ) as $cap ) {
				$caps[ $cap ] = $role_obj->has_cap( $cap );
			}
			$matrix[ $slug ] = array(
				'name' => translate_user_role( $details['name'] ),
				'caps' => $caps,
			);
		}

		return $matrix;
	}

	/**
	 * Apply submitted permission matrix updates (non-administrator roles only).
	 *
	 * @param array<string, array<string, mixed>> $submitted Map of role_slug => [cap => truthy].
	 */
	public static function update_role_matrix( $submitted ) {
		if ( ! is_array( $submitted ) ) {
			$submitted = array();
		}

		$editable = get_editable_roles();
		$allowed  = array_keys( self::delegatable_caps() );

		foreach ( array_keys( $editable ) as $slug ) {
			if ( 'administrator' === $slug ) {
				continue;
			}
			$role_obj = get_role( $slug );
			if ( ! $role_obj ) {
				continue;
			}
			$role_input = isset( $submitted[ $slug ] ) && is_array( $submitted[ $slug ] ) ? $submitted[ $slug ] : array();
			foreach ( $allowed as $cap ) {
				if ( ! empty( $role_input[ $cap ] ) ) {
					$role_obj->add_cap( $cap );
				} else {
					$role_obj->remove_cap( $cap );
				}
			}
		}

		// Guarantee Administrator always retains every capability.
		$admin = get_role( 'administrator' );
		if ( $admin ) {
			foreach ( self::all_caps() as $cap ) {
				$admin->add_cap( $cap );
			}
		}
	}

	/**
	 * Return the lowest capability needed to open the top-level plugin menu.
	 *
	 * @return string
	 */
	public static function menu_capability() {
		if ( current_user_can( self::CAP_RELEASES ) ) {
			return self::CAP_RELEASES;
		}
		if ( current_user_can( self::CAP_IQAMAH ) ) {
			return self::CAP_IQAMAH;
		}
		if ( current_user_can( self::CAP_NOTIFICATIONS ) ) {
			return self::CAP_NOTIFICATIONS;
		}
		return self::CAP_SETTINGS;
	}
}
