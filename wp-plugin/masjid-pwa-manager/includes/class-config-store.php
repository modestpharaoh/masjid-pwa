<?php
/**
 * Atomic JSON storage, strict schema validation, and DB revision history
 * for wp-content/app-config/{iqamah-settings,notifications}.json.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Config_Store {

	const TYPE_IQAMAH        = 'iqamah';
	const TYPE_NOTIFICATIONS = 'notifications';
	const MAX_REVISIONS      = 20;
	const MAX_JSON_BYTES     = 262144; // 256 KB guard against memory-exhaustion JSON payloads.

	/**
	 * Directory where canonical JSON configs live (backward compatible with existing PWAs/APKs).
	 *
	 * @return string
	 */
	public static function app_config_dir() {
		return trailingslashit( wp_normalize_path( WP_CONTENT_DIR ) ) . 'app-config';
	}

	/**
	 * Public URL to wp-content/app-config/<file>.
	 *
	 * @param string $type 'iqamah' or 'notifications'.
	 * @return string
	 */
	public static function public_url( $type ) {
		$filename = ( self::TYPE_NOTIFICATIONS === $type ) ? 'notifications.json' : 'iqamah-settings.json';
		return content_url( 'app-config/' . $filename );
	}

	/**
	 * Filesystem path for config JSON.
	 *
	 * @param string $type 'iqamah' or 'notifications'.
	 * @return string
	 */
	public static function file_path( $type ) {
		$filename = ( self::TYPE_NOTIFICATIONS === $type ) ? 'notifications.json' : 'iqamah-settings.json';
		return trailingslashit( self::app_config_dir() ) . $filename;
	}

	/**
	 * Ensure wp-content/app-config/ directory exists.
	 */
	public static function ensure_app_config_dir() {
		wp_mkdir_p( self::app_config_dir() );
	}

	/**
	 * Create custom revisions table via dbDelta.
	 */
	public static function create_table() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		$table   = $wpdb->prefix . 'masjid_pwa_revisions';
		$charset = $wpdb->get_charset_collate();

		$sql = "CREATE TABLE {$table} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			config_type varchar(32) NOT NULL,
			json_payload longtext NOT NULL,
			summary varchar(255) NOT NULL DEFAULT '',
			user_id bigint(20) unsigned NOT NULL DEFAULT 0,
			created_at datetime NOT NULL,
			PRIMARY KEY  (id),
			KEY config_type_created (config_type, created_at)
		) {$charset};";

		dbDelta( $sql );
		update_option( 'masjid_pwa_manager_db_version', MASJID_PWA_DB_VERSION, true );
	}

	/**
	 * Read current JSON array from wp-content/app-config/, optionally falling back to Prod PWA.
	 *
	 * @param string $type              'iqamah' or 'notifications'.
	 * @param bool   $fallback_to_prod  Whether to fall back to slots/prod/assets/data/*.json.
	 * @return array{data: array<int, mixed>, source: string, mtime: string}
	 */
	public static function read( $type, $fallback_to_prod = true ) {
		$primary = self::file_path( $type );
		if ( is_file( $primary ) ) {
			$decoded = json_decode( (string) file_get_contents( $primary ), true );
			if ( is_array( $decoded ) ) {
				return array(
					'data'   => array_values( $decoded ),
					'source' => 'app-config',
					'mtime'  => gmdate( 'Y-m-d H:i:s', (int) filemtime( $primary ) ) . ' UTC',
				);
			}
		}

		if ( $fallback_to_prod ) {
			$filename = ( self::TYPE_NOTIFICATIONS === $type ) ? 'notifications.json' : 'iqamah-settings.json';
			$prod     = trailingslashit( Masjid_PWA_Release_Manager::slot_dir( 'prod' ) ) . 'assets/data/' . $filename;
			if ( is_file( $prod ) ) {
				$decoded = json_decode( (string) file_get_contents( $prod ), true );
				if ( is_array( $decoded ) ) {
					return array(
						'data'   => array_values( $decoded ),
						'source' => 'prod-pwa-fallback',
						'mtime'  => gmdate( 'Y-m-d H:i:s', (int) filemtime( $prod ) ) . ' UTC',
					);
				}
			}
		}

		return array(
			'data'   => array(),
			'source' => 'empty',
			'mtime'  => '',
		);
	}

	/**
	 * Validate, sanitize, atomically write JSON, and record revision snapshot.
	 *
	 * @param string $type    'iqamah' or 'notifications'.
	 * @param mixed  $raw     Array or JSON string.
	 * @param string $summary Optional change summary.
	 * @return array<string, mixed>|WP_Error
	 */
	public static function save( $type, $raw, $summary = '' ) {
		if ( is_string( $raw ) ) {
			if ( strlen( $raw ) > self::MAX_JSON_BYTES ) {
				return new WP_Error( 'payload_too_large', __( 'JSON payload exceeds the 256 KB safety limit.', 'masjid-pwa-manager' ) );
			}
			$decoded = json_decode( $raw, true, 16 );
			if ( JSON_ERROR_NONE !== json_last_error() ) {
				return new WP_Error(
					'invalid_json',
					sprintf(
						/* translators: %s: JSON error */
						__( 'Invalid JSON syntax: %s', 'masjid-pwa-manager' ),
						json_last_error_msg()
					)
				);
			}
			$raw = $decoded;
		}

		if ( self::TYPE_IQAMAH === $type ) {
			$clean = self::validate_and_sanitize_iqamah( $raw );
		} elseif ( self::TYPE_NOTIFICATIONS === $type ) {
			$clean = self::validate_and_sanitize_notifications( $raw );
		} else {
			return new WP_Error( 'unknown_type', __( 'Unknown config type.', 'masjid-pwa-manager' ) );
		}

		if ( is_wp_error( $clean ) ) {
			return $clean;
		}

		self::ensure_app_config_dir();
		Masjid_PWA_Htaccess_Manager::sync_app_config_htaccess();

		$json_str = wp_json_encode( $clean, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		if ( false === $json_str ) {
			return new WP_Error( 'encode_failed', __( 'Failed to encode JSON.', 'masjid-pwa-manager' ) );
		}
		$json_str .= "\n";

		$dest = self::file_path( $type );
		$tmp  = $dest . '.tmp-' . wp_generate_password( 8, false, false );
		if ( false === @file_put_contents( $tmp, $json_str, LOCK_EX ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			return new WP_Error(
				'write_failed',
				sprintf(
					/* translators: %s: path */
					__( 'Failed to write config file (%s). Check directory permissions on wp-content/app-config/.', 'masjid-pwa-manager' ),
					$dest
				)
			);
		}
		@chmod( $tmp, 0644 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		if ( ! @rename( $tmp, $dest ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			@unlink( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			return new WP_Error( 'rename_failed', __( 'Failed atomically replacing config file.', 'masjid-pwa-manager' ) );
		}

		$auto_summary = trim( sanitize_text_field( $summary ) );
		if ( '' === $auto_summary ) {
			$auto_summary = sprintf( 'Saved %d item(s)', count( $clean ) );
		}
		self::record_revision( $type, $json_str, $auto_summary );

		if ( self::TYPE_IQAMAH === $type ) {
			Masjid_PWA_Legacy_Rest_API::on_data_changed();
		}

		return array(
			'data'      => $clean,
			'count'     => count( $clean ),
			'mtime'     => gmdate( 'Y-m-d H:i:s', (int) filemtime( $dest ) ) . ' UTC',
			'revisions' => self::list_revisions( $type ),
		);
	}

	/**
	 * Validate and sanitize iqamah-settings.json array.
	 *
	 * @param mixed $input Decoded JSON value.
	 * @return array<int, array<string, mixed>>|WP_Error
	 */
	public static function validate_and_sanitize_iqamah( $input ) {
		if ( ! is_array( $input ) || ( ! empty( $input ) && array_keys( $input ) !== range( 0, count( $input ) - 1 ) ) ) {
			return new WP_Error( 'not_array', __( 'iqamah-settings.json must be a JSON array of schedule rules.', 'masjid-pwa-manager' ) );
		}

		$limit = (int) Masjid_PWA_Settings::get( 'max_iqamah_rules', 25 );
		if ( count( $input ) > $limit ) {
			return new WP_Error(
				'limit_exceeded',
				sprintf( __( 'Maximum of %d Iqamah schedule rules allowed.', 'masjid-pwa-manager' ), $limit )
			);
		}

		$prayers = array( 'fajr', 'zuhr', 'asr', 'maghrib', 'isha' );
		$clean   = array();

		foreach ( $input as $idx => $item ) {
			$row_num = $idx + 1;
			if ( ! is_array( $item ) ) {
				return new WP_Error( 'invalid_item', sprintf( __( 'Rule #%d must be an object.', 'masjid-pwa-manager' ), $row_num ) );
			}

			$start_date = trim( (string) ( $item['startDate'] ?? '' ) );
			if ( ! self::is_valid_iso_date( $start_date ) ) {
				return new WP_Error(
					'invalid_date',
					sprintf( __( 'Rule #%d has invalid startDate "%s" (expected YYYY-MM-DD).', 'masjid-pwa-manager' ), $row_num, $start_date )
				);
			}

			$row = array(
				'startDate'   => $start_date,
				'description' => sanitize_text_field( (string) ( $item['description'] ?? '' ) ),
			);

			foreach ( $prayers as $prayer ) {
				$rule = $item[ $prayer ] ?? null;
				if ( ! is_array( $rule ) || empty( $rule['type'] ) ) {
					return new WP_Error(
						'missing_prayer',
						sprintf( __( 'Rule #%1$d is missing a valid "%2$s" setting.', 'masjid-pwa-manager' ), $row_num, $prayer )
					);
				}

				$rtype = strtolower( trim( (string) $rule['type'] ) );
				if ( 'offset' === $rtype ) {
					if ( ! isset( $rule['value'] ) || ! is_numeric( $rule['value'] ) ) {
						return new WP_Error(
							'invalid_offset',
							sprintf( __( 'Rule #%1$d "%2$s" offset must be a number.', 'masjid-pwa-manager' ), $row_num, $prayer )
						);
					}
					$minutes = (int) $rule['value'];
					if ( $minutes < 0 || $minutes > 120 ) {
						return new WP_Error(
							'offset_range',
							sprintf( __( 'Rule #%1$d "%2$s" offset must be between 0 and 120 minutes.', 'masjid-pwa-manager' ), $row_num, $prayer )
						);
					}
					$row[ $prayer ] = array(
						'type'  => 'offset',
						'value' => $minutes,
					);
				} elseif ( 'fixed' === $rtype ) {
					$time = trim( (string) ( $rule['value'] ?? '' ) );
					if ( ! self::is_valid_hhmm( $time ) ) {
						return new WP_Error(
							'invalid_fixed_time',
							sprintf( __( 'Rule #%1$d "%2$s" fixed time "%3$s" must be HH:MM (24-hour).', 'masjid-pwa-manager' ), $row_num, $prayer, $time )
						);
					}
					$row[ $prayer ] = array(
						'type'  => 'fixed',
						'value' => $time,
					);
				} elseif ( 'maghrib' === $rtype && 'isha' === $prayer ) {
					$row[ $prayer ] = array( 'type' => 'maghrib' );
				} else {
					return new WP_Error(
						'invalid_rule_type',
						sprintf( __( 'Rule #%1$d "%2$s" has unsupported type "%3$s".', 'masjid-pwa-manager' ), $row_num, $prayer, $rtype )
					);
				}
			}

			// Jumuah slots (up to 3).
			$raw_jumuah = isset( $item['jumuah'] ) && is_array( $item['jumuah'] ) ? $item['jumuah'] : array();
			if ( count( $raw_jumuah ) > 3 ) {
				return new WP_Error(
					'too_many_jumuah',
					sprintf( __( 'Rule #%d supports at most 3 Jumuah slots.', 'masjid-pwa-manager' ), $row_num )
				);
			}
			$clean_jumuah = array();
			foreach ( $raw_jumuah as $j_idx => $j ) {
				if ( is_string( $j ) ) {
					$j_time  = trim( $j );
					$j_label = '';
				} elseif ( is_array( $j ) ) {
					$j_time  = trim( (string) ( $j['time'] ?? '' ) );
					$j_label = sanitize_text_field( (string) ( $j['label'] ?? '' ) );
				} else {
					continue;
				}
				if ( ! self::is_valid_hhmm( $j_time ) ) {
					return new WP_Error(
						'invalid_jumuah_time',
						sprintf( __( 'Rule #%1$d Jumuah #%2$d time "%3$s" must be HH:MM.', 'masjid-pwa-manager' ), $row_num, $j_idx + 1, $j_time )
					);
				}
				$clean_jumuah[] = array(
					'time'  => $j_time,
					'label' => $j_label,
				);
			}
			$row['jumuah'] = $clean_jumuah;

			$hijri_offset       = isset( $item['hijriOffset'] ) && is_numeric( $item['hijriOffset'] ) ? (int) $item['hijriOffset'] : 0;
			$row['hijriOffset'] = max( -3, min( 3, $hijri_offset ) );

			$clean[] = $row;
		}

		return $clean;
	}

	/**
	 * Validate and sanitize notifications.json array.
	 *
	 * @param mixed $input Decoded JSON value.
	 * @return array<int, array<string, mixed>>|WP_Error
	 */
	public static function validate_and_sanitize_notifications( $input ) {
		if ( ! is_array( $input ) || ( ! empty( $input ) && array_keys( $input ) !== range( 0, count( $input ) - 1 ) ) ) {
			return new WP_Error( 'not_array', __( 'notifications.json must be a JSON array of announcements.', 'masjid-pwa-manager' ) );
		}

		$limit = (int) Masjid_PWA_Settings::get( 'max_notifications', 30 );
		if ( count( $input ) > $limit ) {
			return new WP_Error(
				'limit_exceeded',
				sprintf( __( 'Maximum of %d announcements allowed.', 'masjid-pwa-manager' ), $limit )
			);
		}

		$clean = array();
		foreach ( $input as $idx => $item ) {
			$row_num = $idx + 1;
			if ( ! is_array( $item ) ) {
				return new WP_Error( 'invalid_item', sprintf( __( 'Announcement #%d must be an object.', 'masjid-pwa-manager' ), $row_num ) );
			}

			$message = sanitize_textarea_field( (string) ( $item['message'] ?? '' ) );
			if ( '' === trim( $message ) ) {
				return new WP_Error( 'empty_message', sprintf( __( 'Announcement #%d message cannot be empty.', 'masjid-pwa-manager' ), $row_num ) );
			}

			$start_date = trim( (string) ( $item['startDate'] ?? '' ) );
			$end_date   = trim( (string) ( $item['endDate'] ?? '' ) );
			if ( '' !== $start_date && ! self::is_valid_iso_date( $start_date ) ) {
				return new WP_Error( 'invalid_start', sprintf( __( 'Announcement #%d startDate must be YYYY-MM-DD.', 'masjid-pwa-manager' ), $row_num ) );
			}
			if ( '' !== $end_date && ! self::is_valid_iso_date( $end_date ) ) {
				return new WP_Error( 'invalid_end', sprintf( __( 'Announcement #%d endDate must be YYYY-MM-DD.', 'masjid-pwa-manager' ), $row_num ) );
			}
			if ( '' !== $start_date && '' !== $end_date && $end_date < $start_date ) {
				return new WP_Error( 'date_order', sprintf( __( 'Announcement #%d endDate cannot be earlier than startDate.', 'masjid-pwa-manager' ), $row_num ) );
			}

			$qr_link = trim( (string) ( $item['qrLink'] ?? '' ) );
			if ( '' !== $qr_link ) {
				$validated_url = wp_http_validate_url( $qr_link );
				if ( false === $validated_url || ! preg_match( '#^https?://#i', $validated_url ) ) {
					return new WP_Error(
						'invalid_qr_link',
						sprintf( __( 'Announcement #%d qrLink must be a valid http:// or https:// URL.', 'masjid-pwa-manager' ), $row_num )
					);
				}
				$qr_link = esc_url_raw( $validated_url, array( 'http', 'https' ) );
			}

			$duration  = isset( $item['duration'] ) && is_numeric( $item['duration'] ) ? (int) $item['duration'] : 10;
			$font_size = isset( $item['fontSize'] ) && is_numeric( $item['fontSize'] ) ? (int) $item['fontSize'] : 3;

			$clean[] = array(
				'message'          => $message,
				'startDate'        => $start_date,
				'endDate'          => $end_date,
				'duration'         => max( 1, min( 120, $duration ) ),
				'important'        => ! empty( $item['important'] ),
				'fontSize'         => max( 1, min( 5, $font_size ) ),
				'qrLink'           => $qr_link,
				'hide-in-portrait' => ! empty( $item['hide-in-portrait'] ),
				'tv-only'          => ! empty( $item['tv-only'] ),
			);
		}

		return $clean;
	}

	/**
	 * Store a revision snapshot and prune beyond MAX_REVISIONS.
	 *
	 * @param string $type         'iqamah' or 'notifications'.
	 * @param string $json_payload Encoded JSON string.
	 * @param string $summary      Human summary.
	 */
	private static function record_revision( $type, $json_payload, $summary ) {
		global $wpdb;
		$table = $wpdb->prefix . 'masjid_pwa_revisions';
		$wpdb->insert(
			$table,
			array(
				'config_type'  => $type,
				'json_payload' => $json_payload,
				'summary'      => substr( $summary, 0, 250 ),
				'user_id'      => get_current_user_id(),
				'created_at'   => gmdate( 'Y-m-d H:i:s' ),
			),
			array( '%s', '%s', '%s', '%d', '%s' )
		);

		// Keep only the latest MAX_REVISIONS entries per type.
		$keep_ids = $wpdb->get_col(
			$wpdb->prepare(
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				"SELECT id FROM `{$table}` WHERE config_type = %s ORDER BY id DESC LIMIT %d",
				$type,
				self::MAX_REVISIONS
			)
		);
		if ( ! empty( $keep_ids ) ) {
			$placeholders = implode( ',', array_fill( 0, count( $keep_ids ), '%d' ) );
			$params       = array_merge( array( $type ), array_map( 'intval', $keep_ids ) );
			$wpdb->query(
				$wpdb->prepare(
					// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					"DELETE FROM `{$table}` WHERE config_type = %s AND id NOT IN ({$placeholders})",
					$params
				)
			);
		}
	}

	/**
	 * Return latest revisions metadata for a config type.
	 *
	 * @param string $type 'iqamah' or 'notifications'.
	 * @return array<int, array<string, mixed>>
	 */
	public static function list_revisions( $type ) {
		global $wpdb;
		$table = $wpdb->prefix . 'masjid_pwa_revisions';
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				"SELECT id, summary, user_id, created_at FROM `{$table}` WHERE config_type = %s ORDER BY id DESC LIMIT %d",
				$type,
				self::MAX_REVISIONS
			),
			ARRAY_A
		);

		if ( ! is_array( $rows ) ) {
			return array();
		}

		$out = array();
		foreach ( $rows as $row ) {
			$user  = ! empty( $row['user_id'] ) ? get_userdata( (int) $row['user_id'] ) : false;
			$out[] = array(
				'id'         => (int) $row['id'],
				'summary'    => (string) $row['summary'],
				'user'       => $user ? $user->user_login : 'system',
				'created_at' => (string) $row['created_at'] . ' UTC',
			);
		}
		return $out;
	}

	/**
	 * Restore a saved revision by ID.
	 *
	 * @param string $type        'iqamah' or 'notifications'.
	 * @param int    $revision_id Revision row ID.
	 * @return array<string, mixed>|WP_Error
	 */
	public static function restore_revision( $type, $revision_id ) {
		global $wpdb;
		$table = $wpdb->prefix . 'masjid_pwa_revisions';
		$row   = $wpdb->get_row(
			$wpdb->prepare(
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				"SELECT id, json_payload, created_at FROM `{$table}` WHERE id = %d AND config_type = %s",
				absint( $revision_id ),
				$type
			),
			ARRAY_A
		);

		if ( ! $row ) {
			return new WP_Error( 'revision_not_found', __( 'Revision not found.', 'masjid-pwa-manager' ) );
		}

		return self::save(
			$type,
			(string) $row['json_payload'],
			sprintf( 'Restored revision #%d (%s UTC)', (int) $row['id'], (string) $row['created_at'] )
		);
	}

	/**
	 * Validate YYYY-MM-DD calendar date.
	 *
	 * @param string $value Date string.
	 * @return bool
	 */
	private static function is_valid_iso_date( $value ) {
		if ( ! preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m ) ) {
			return false;
		}
		return checkdate( (int) $m[2], (int) $m[3], (int) $m[1] );
	}

	/**
	 * Validate 24-hour HH:MM time string.
	 *
	 * @param string $value Time string.
	 * @return bool
	 */
	private static function is_valid_hhmm( $value ) {
		return (bool) preg_match( '/^(?:[01]\d|2[0-3]):[0-5]\d$/', $value );
	}
}
