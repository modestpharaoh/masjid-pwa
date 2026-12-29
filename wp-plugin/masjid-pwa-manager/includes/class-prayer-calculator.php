<?php
/**
 * PHP Prayer, Iqamah, DST, Hijri & Jumuah calculation engine.
 * Maintains field-for-field compatibility with legacy /wp-json/dpt/v1/prayertime
 * while supporting global timezones, Jumuah labels, and live next_prayer countdowns.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Prayer_Calculator {

	/**
	 * Cached IntlDateFormatter instances keyed by timezone name (avoids 365 ICU allocations on year requests).
	 *
	 * @var array<string, IntlDateFormatter|false>
	 */
	private static $hijri_formatters = array();

	const HIJRI_MONTHS = array(
		'Muharram',
		'Safar',
		"Rabi' al-Awwal",
		"Rabi' al-Thani",
		'Jumada al-Awwal',
		'Jumada al-Akhirah',
		'Rajab',
		"Sha'ban",
		'Ramadan',
		'Shawwal',
		"Dhu al-Qi'dah",
		'Dhu al-Hijjah',
	);

	/**
	 * Resolve masjid DateTimeZone: Settings override -> Prod PWA app-config -> WP timezone -> UTC.
	 *
	 * @return DateTimeZone
	 */
	public static function resolve_timezone() {
		$override = trim( (string) Masjid_PWA_Settings::get( 'timezone_override', '' ) );
		if ( '' !== $override ) {
			try {
				return new DateTimeZone( $override );
			} catch ( Exception $e ) {
				// Fall through.
			}
		}

		$app_cfg = Masjid_PWA_Release_Manager::read_slot_app_config( 'prod' );
		if ( ! empty( $app_cfg['masjidTimeZone'] ) ) {
			try {
				return new DateTimeZone( (string) $app_cfg['masjidTimeZone'] );
			} catch ( Exception $e ) {
				// Fall through.
			}
		}

		if ( function_exists( 'wp_timezone' ) ) {
			return wp_timezone();
		}
		return new DateTimeZone( 'UTC' );
	}

	/**
	 * Resolve combined summer Isha offset after Maghrib Iqamah (minutes).
	 *
	 * @return int
	 */
	public static function resolve_isha_maghrib_offset() {
		$app_cfg = Masjid_PWA_Release_Manager::read_slot_app_config( 'prod' );
		if ( isset( $app_cfg['ishaIqamahOffsetFromMaghrib'] ) && is_numeric( $app_cfg['ishaIqamahOffsetFromMaghrib'] ) ) {
			return max( 0, min( 60, (int) $app_cfg['ishaIqamahOffsetFromMaghrib'] ) );
		}
		return max( 0, min( 60, (int) Masjid_PWA_Settings::get( 'isha_maghrib_offset', 10 ) ) );
	}

	/**
	 * Locate prayers-schedule.json from Prod slot (falling back to Dev slot if Prod not uploaded yet).
	 *
	 * @return string
	 */
	public static function schedule_file_path() {
		$prod = trailingslashit( Masjid_PWA_Release_Manager::slot_dir( 'prod' ) ) . 'assets/data/prayers-schedule.json';
		if ( is_file( $prod ) ) {
			return $prod;
		}
		$dev = trailingslashit( Masjid_PWA_Release_Manager::slot_dir( 'dev' ) ) . 'assets/data/prayers-schedule.json';
		if ( is_file( $dev ) ) {
			return $dev;
		}
		return '';
	}

	/**
	 * Load decoded prayers-schedule.json.
	 *
	 * @return array<string, mixed>|WP_Error
	 */
	public static function load_schedule() {
		$path = self::schedule_file_path();
		if ( '' === $path || ! is_file( $path ) ) {
			return new WP_Error(
				'missing_schedule',
				__( 'No prayers-schedule.json found. Upload a Masjid PWA release to Production (or Development) first.', 'masjid-pwa-manager' )
			);
		}
		$data = json_decode( (string) file_get_contents( $path ), true );
		if ( ! is_array( $data ) || ! isset( $data['standard'], $data['leap'] ) ) {
			return new WP_Error( 'invalid_schedule', __( 'prayers-schedule.json is invalid (missing standard/leap objects).', 'masjid-pwa-manager' ) );
		}
		return $data;
	}

	/**
	 * Check if a Gregorian year is a leap year.
	 *
	 * @param int $year Year.
	 * @return bool
	 */
	public static function is_leap_year( $year ) {
		return ( 0 === $year % 4 && 0 !== $year % 100 ) || ( 0 === $year % 400 );
	}

	/**
	 * Find the active Iqamah rule for a YYYY-MM-DD date.
	 *
	 * @param array<int, array<string, mixed>> $settings_array Iqamah rules.
	 * @param string                           $iso_date       YYYY-MM-DD.
	 * @return array<string, mixed>|null
	 */
	public static function get_active_iqamah_rule( $settings_array, $iso_date ) {
		if ( empty( $settings_array ) || ! is_array( $settings_array ) ) {
			return null;
		}
		$sorted = $settings_array;
		usort(
			$sorted,
			function ( $a, $b ) {
				return strcmp( (string) ( $b['startDate'] ?? '' ), (string) ( $a['startDate'] ?? '' ) );
			}
		);

		foreach ( $sorted as $rule ) {
			if ( isset( $rule['startDate'] ) && (string) $rule['startDate'] <= $iso_date ) {
				return $rule;
			}
		}

		return end( $sorted ) ?: null;
	}

	/**
	 * Format hour & minute as HH:MM:00.
	 *
	 * @param int $hour   Hour (may wrap mod 24).
	 * @param int $minute Minute.
	 * @return string
	 */
	private static function format_hms( $hour, $minute ) {
		$total = ( ( (int) $hour * 60 + (int) $minute ) % 1440 + 1440 ) % 1440;
		return sprintf( '%02d:%02d:00', intdiv( $total, 60 ), $total % 60 );
	}

	/**
	 * Apply an Iqamah rule (fixed | offset | maghrib) to a base HH:MM:00 string.
	 *
	 * @param string                    $base_hms            Base time HH:MM:00.
	 * @param array<string, mixed>|null $rule                Rule array.
	 * @param array<string, string>     $context             Context (e.g. maghrib_jamah).
	 * @param int                       $isha_maghrib_offset Combined Isha offset in minutes.
	 * @return string
	 */
	public static function apply_iqamah_rule( $base_hms, $rule, $context = array(), $isha_maghrib_offset = 10 ) {
		if ( ! is_array( $rule ) || empty( $rule['type'] ) ) {
			return $base_hms;
		}

		$parts = explode( ':', $base_hms );
		$h     = (int) ( $parts[0] ?? 0 );
		$m     = (int) ( $parts[1] ?? 0 );
		$type  = strtolower( (string) $rule['type'] );

		if ( 'fixed' === $type && ! empty( $rule['value'] ) ) {
			$val = trim( (string) $rule['value'] );
			return ( 2 === count( explode( ':', $val ) ) ) ? $val . ':00' : $val;
		}

		if ( 'offset' === $type ) {
			$offset = (int) ( $rule['value'] ?? 0 );
			return self::format_hms( $h, $m + $offset );
		}

		if ( 'maghrib' === $type && ! empty( $context['maghrib_jamah'] ) ) {
			$mp = explode( ':', $context['maghrib_jamah'] );
			return self::format_hms( (int) ( $mp[0] ?? 0 ), (int) ( $mp[1] ?? 0 ) + (int) $isha_maghrib_offset );
		}

		return $base_hms;
	}

	/**
	 * Convert a DateTimeImmutable to Hijri date string & Ramadan flag, honoring hijriOffset.
	 *
	 * @param DateTimeImmutable $date         Date in masjid timezone.
	 * @param int               $hijri_offset Day offset (-3..+3).
	 * @return array{formatted: string, month: int, is_ramadan: string}
	 */
	public static function compute_hijri( DateTimeImmutable $date, $hijri_offset = 0 ) {
		$shifted = ( 0 !== (int) $hijri_offset )
			? $date->modify( ( (int) $hijri_offset > 0 ? '+' : '' ) . (int) $hijri_offset . ' days' )
			: $date;

		if ( class_exists( 'IntlDateFormatter' ) ) {
			$tz_name = $shifted->getTimezone()->getName();
			if ( ! array_key_exists( $tz_name, self::$hijri_formatters ) ) {
				try {
					self::$hijri_formatters[ $tz_name ] = new IntlDateFormatter(
						'en_US@calendar=islamic-umalqura',
						IntlDateFormatter::NONE,
						IntlDateFormatter::NONE,
						$tz_name,
						IntlDateFormatter::TRADITIONAL,
						'd-M-y'
					);
				} catch ( Exception $e ) {
					self::$hijri_formatters[ $tz_name ] = false;
				}
			}
			$fmt = self::$hijri_formatters[ $tz_name ];
			if ( $fmt ) {
				$raw = $fmt->format( $shifted );
				if ( is_string( $raw ) && preg_match( '/^(\d+)-(\d+)-(\d+)$/', $raw, $m ) ) {
					$day       = (int) $m[1];
					$month_num = (int) $m[2];
					$year      = (int) $m[3];
					if ( $month_num >= 1 && $month_num <= 12 ) {
						return array(
							'formatted'  => $day . ' ' . self::HIJRI_MONTHS[ $month_num - 1 ] . ' ' . $year,
							'month'      => $month_num,
							'is_ramadan' => ( 9 === $month_num ) ? '1' : '0',
						);
					}
				}
			}
		}

		// Pure-PHP Kuwaiti / tabular Islamic calendar fallback when php-intl is absent.
		$y  = (int) $shifted->format( 'Y' );
		$m  = (int) $shifted->format( 'n' );
		$d  = (int) $shifted->format( 'j' );
		$jd = gregoriantojd_fallback( $m, $d, $y );

		$l  = $jd - 1948440 + 10632;
		$n  = intdiv( $l - 1, 10631 );
		$l  = $l - 10631 * $n + 354;
		$j  = ( intdiv( 10985 - $l, 5316 ) ) * ( intdiv( 50 * $l, 17719 ) )
			+ ( intdiv( $l, 5670 ) ) * ( intdiv( 43 * $l, 15238 ) );
		$l  = $l - ( intdiv( 30 - $j, 15 ) ) * ( intdiv( 17719 * $j, 50 ) )
			- ( intdiv( $j, 16 ) ) * ( intdiv( 15238 * $j, 43 ) ) + 29;
		$hm = intdiv( 24 * $l, 709 );
		$hd = $l - intdiv( 709 * $hm, 24 );
		$hy = 30 * $n + $j - 30;

		$month_name = ( $hm >= 1 && $hm <= 12 ) ? self::HIJRI_MONTHS[ $hm - 1 ] : (string) $hm;
		return array(
			'formatted'  => $hd . ' ' . $month_name . ' ' . $hy,
			'month'      => $hm,
			'is_ramadan' => ( 9 === $hm ) ? '1' : '0',
		);
	}

	/**
	 * Compute detailed day prayer data.
	 *
	 * @param DateTimeImmutable                $date_obj        Target date in masjid timezone.
	 * @param array<string, mixed>             $schedule_json   Decoded prayers-schedule.json.
	 * @param array<int, array<string, mixed>> $iqamah_settings Decoded iqamah-settings.json.
	 * @param int                              $isha_offset     Combined Isha offset after Maghrib Iqamah.
	 * @return array<string, mixed>|null
	 */
	public static function get_day_data( DateTimeImmutable $date_obj, $schedule_json, $iqamah_settings, $isha_offset = 10 ) {
		$year     = (int) $date_obj->format( 'Y' );
		$key      = self::is_leap_year( $year ) ? 'leap' : 'standard';
		$month_k  = (string) (int) $date_obj->format( 'n' );
		$day_k    = (string) (int) $date_obj->format( 'j' );
		$day_arr  = $schedule_json[ $key ][ $month_k ][ $day_k ] ?? null;

		if ( ! is_array( $day_arr ) || count( $day_arr ) < 6 ) {
			return null;
		}

		// Use noon in masjid timezone to avoid ambiguous DST transition midnight hours.
		$noon    = $date_obj->setTime( 12, 0, 0 );
		$is_dst  = ( '1' === $noon->format( 'I' ) );
		$dst_add = $is_dst ? 1 : 0;

		$iso_date = $date_obj->format( 'Y-m-d' );
		$active   = self::get_active_iqamah_rule( $iqamah_settings, $iso_date ) ?: array();
		$h_offset = isset( $active['hijriOffset'] ) ? (int) $active['hijriOffset'] : 0;
		$hijri    = self::compute_hijri( $date_obj, $h_offset );

		$f_base = self::format_hms( (int) $day_arr[0][0] + $dst_add, (int) $day_arr[0][1] );
		$s_base = self::format_hms( (int) $day_arr[1][0] + $dst_add, (int) $day_arr[1][1] );
		$z_base = self::format_hms( (int) $day_arr[2][0] + $dst_add, (int) $day_arr[2][1] );
		$a_base = self::format_hms( (int) $day_arr[3][0] + $dst_add, (int) $day_arr[3][1] );
		$m_base = self::format_hms( (int) $day_arr[4][0] + $dst_add, (int) $day_arr[4][1] );
		$i_base = self::format_hms( (int) $day_arr[5][0] + $dst_add, (int) $day_arr[5][1] );

		$m_jamah = self::apply_iqamah_rule( $m_base, $active['maghrib'] ?? null );
		$jumuah  = ! empty( $active['jumuah'] ) && is_array( $active['jumuah'] )
			? $active['jumuah']
			: ( $is_dst ? array( '13:15', '14:15' ) : array( '12:15', '13:15' ) );

		return array(
			'd_date'             => $iso_date,
			'hijri_date_convert' => $hijri['formatted'],
			'is_ramadan'         => $hijri['is_ramadan'],
			'fajr_begins'        => $f_base,
			'fajr_jamah'         => self::apply_iqamah_rule( $f_base, $active['fajr'] ?? null ),
			'sunrise'            => $s_base,
			'zuhr_begins'        => $z_base,
			'zuhr_jamah'         => self::apply_iqamah_rule( $z_base, $active['zuhr'] ?? null ),
			'asr_mithl_1'        => $a_base,
			'asr_jamah'          => self::apply_iqamah_rule( $a_base, $active['asr'] ?? null ),
			'maghrib_begins'     => $m_base,
			'maghrib_jamah'      => $m_jamah,
			'isha_begins'        => $i_base,
			'isha_jamah'         => self::apply_iqamah_rule( $i_base, $active['isha'] ?? null, array( 'maghrib_jamah' => $m_jamah ), $isha_offset ),
			'jumuah'             => $jumuah,
			'active_rule_start'  => (string) ( $active['startDate'] ?? '' ),
			'active_rule_desc'   => (string) ( $active['description'] ?? '' ),
			'is_dst'             => $is_dst,
		);
	}

	/**
	 * Convert day data into exact legacy DPT object structure.
	 *
	 * @param array<string, mixed> $data Day data from get_day_data().
	 * @return array<string, mixed>
	 */
	public static function to_legacy_object( $data ) {
		return array(
			'd_date'         => $data['d_date'],
			'fajr_begins'    => $data['fajr_begins'],
			'fajr_jamah'     => $data['fajr_jamah'],
			'sunrise'        => $data['sunrise'],
			'zuhr_begins'    => $data['zuhr_begins'],
			'zuhr_jamah'     => $data['zuhr_jamah'],
			'asr_mithl_1'    => $data['asr_mithl_1'],
			'asr_mithl_2'    => $data['asr_mithl_1'],
			'asr_jamah'      => $data['asr_jamah'],
			'maghrib_begins' => $data['maghrib_begins'],
			'maghrib_jamah'  => $data['maghrib_jamah'],
			'isha_begins'    => $data['isha_begins'],
			'isha_jamah'     => $data['isha_jamah'],
			'is_ramadan'     => $data['is_ramadan'],
			'hijri_date'     => $data['hijri_date_convert'],
		);
	}

	/**
	 * Build the full `filter=today` (or specific day) payload: [ { ... } ].
	 *
	 * @param DateTimeImmutable|null                $now_override     Optional DateTimeImmutable in masjid timezone.
	 * @param array<int, array<string, mixed>>|null $iqamah_override  Optional unsaved rules (for Admin Live Preview).
	 * @return array<int, array<string, mixed>>|WP_Error
	 */
	public static function build_today_payload( $now_override = null, $iqamah_override = null ) {
		$schedule = self::load_schedule();
		if ( is_wp_error( $schedule ) ) {
			return $schedule;
		}

		$tz          = self::resolve_timezone();
		$now         = $now_override instanceof DateTimeImmutable ? $now_override->setTimezone( $tz ) : new DateTimeImmutable( 'now', $tz );
		$tomorrow_dt = $now->modify( '+1 day' );
		$iqamah      = is_array( $iqamah_override ) ? $iqamah_override : Masjid_PWA_Config_Store::read( Masjid_PWA_Config_Store::TYPE_IQAMAH )['data'];
		$isha_offset = self::resolve_isha_maghrib_offset();

		$today_raw    = self::get_day_data( $now, $schedule, $iqamah, $isha_offset );
		$tomorrow_raw = self::get_day_data( $tomorrow_dt, $schedule, $iqamah, $isha_offset );
		if ( ! $today_raw || ! $tomorrow_raw ) {
			return new WP_Error( 'day_missing', __( 'Could not compute prayer times for requested date.', 'masjid-pwa-manager' ) );
		}

		$today_obj                  = self::to_legacy_object( $today_raw );
		$today_obj['jamah_changes'] = array(
			'fajr_jamah'    => $tomorrow_raw['fajr_jamah'],
			'maghrib_jamah' => $tomorrow_raw['maghrib_jamah'],
			'isha_jamah'    => $tomorrow_raw['isha_jamah'],
		);
		$today_obj['tomorrow']           = self::to_legacy_object( $tomorrow_raw );
		$today_obj['hijri_date_convert'] = $today_raw['hijri_date_convert'];

		$jumuah_times  = array();
		$jumuah_labels = array();
		foreach ( $today_raw['jumuah'] as $j ) {
			if ( is_array( $j ) ) {
				$jumuah_times[]  = (string) ( $j['time'] ?? '' );
				$jumuah_labels[] = (string) ( $j['label'] ?? '' );
			} else {
				$jumuah_times[]  = (string) $j;
				$jumuah_labels[] = '';
			}
		}
		$today_obj['jumuah']       = $jumuah_times;
		$today_obj['jumuah_label'] = $jumuah_labels;

		// Live next_prayer calculation relative to $now.
		$prayers = array(
			array( 'name' => 'fajr', 'time' => $today_raw['fajr_begins'] ),
			array( 'name' => 'zuhr', 'time' => $today_raw['zuhr_begins'] ),
			array( 'name' => 'asr', 'time' => $today_raw['asr_mithl_1'] ),
			array( 'name' => 'maghrib', 'time' => $today_raw['maghrib_begins'] ),
			array( 'name' => 'isha', 'time' => $today_raw['isha_begins'] ),
		);

		$now_hms = $now->format( 'H:i:s' );
		$next    = null;
		foreach ( $prayers as $p ) {
			if ( $p['time'] > $now_hms ) {
				$p_parts = explode( ':', $p['time'] );
				$p_dt    = $now->setTime( (int) $p_parts[0], (int) $p_parts[1], 0 );
				$diff    = (int) floor( ( $p_dt->getTimestamp() - $now->getTimestamp() ) / 60 );
				$next    = array(
					'prayerName' => $p['name'],
					'timeLeft'   => max( 0, $diff ),
				);
				break;
			}
		}
		if ( null === $next ) {
			$f_parts = explode( ':', $tomorrow_raw['fajr_begins'] );
			$f_dt    = $tomorrow_dt->setTime( (int) $f_parts[0], (int) $f_parts[1], 0 );
			$diff    = (int) floor( ( $f_dt->getTimestamp() - $now->getTimestamp() ) / 60 );
			$next    = array(
				'prayerName' => 'fajr',
				'timeLeft'   => max( 0, $diff ),
			);
		}
		$today_obj['next_prayer'] = $next;

		return array( $today_obj );
	}

	/**
	 * Build `filter=month` payload wrapped in legacy double-array: [ [ day1, ... ] ].
	 *
	 * @param int|null $year  4-digit year.
	 * @param int|null $month 1..12.
	 * @return array<int, array<int, array<string, mixed>>>|WP_Error
	 */
	public static function build_month_payload( $year = null, $month = null ) {
		$schedule = self::load_schedule();
		if ( is_wp_error( $schedule ) ) {
			return $schedule;
		}

		$tz    = self::resolve_timezone();
		$now   = new DateTimeImmutable( 'now', $tz );
		$year  = $year ? max( 1970, min( 2100, (int) $year ) ) : (int) $now->format( 'Y' );
		$month = $month ? max( 1, min( 12, (int) $month ) ) : (int) $now->format( 'n' );

		$iqamah      = Masjid_PWA_Config_Store::read( Masjid_PWA_Config_Store::TYPE_IQAMAH )['data'];
		$isha_offset = self::resolve_isha_maghrib_offset();
		$first_day   = new DateTimeImmutable( sprintf( '%04d-%02d-01 12:00:00', $year, $month ), $tz );
		$days_count  = (int) $first_day->format( 't' );
		$result      = array();

		for ( $d = 1; $d <= $days_count; $d++ ) {
			$dt   = $first_day->setDate( $year, $month, $d );
			$data = self::get_day_data( $dt, $schedule, $iqamah, $isha_offset );
			if ( $data ) {
				$result[] = self::to_legacy_object( $data );
			}
		}

		return array( $result );
	}

	/**
	 * Build `filter=year` payload wrapped in legacy double-array: [ [ day1, ... ] ].
	 *
	 * @param int|null $year 4-digit year.
	 * @return array<int, array<int, array<string, mixed>>>|WP_Error
	 */
	public static function build_year_payload( $year = null ) {
		$schedule = self::load_schedule();
		if ( is_wp_error( $schedule ) ) {
			return $schedule;
		}

		$tz          = self::resolve_timezone();
		$now         = new DateTimeImmutable( 'now', $tz );
		$year        = $year ? max( 1970, min( 2100, (int) $year ) ) : (int) $now->format( 'Y' );
		$iqamah      = Masjid_PWA_Config_Store::read( Masjid_PWA_Config_Store::TYPE_IQAMAH )['data'];
		$isha_offset = self::resolve_isha_maghrib_offset();
		$result      = array();

		for ( $m = 1; $m <= 12; $m++ ) {
			$first_day  = new DateTimeImmutable( sprintf( '%04d-%02d-01 12:00:00', $year, $m ), $tz );
			$days_count = (int) $first_day->format( 't' );
			for ( $d = 1; $d <= $days_count; $d++ ) {
				$dt   = $first_day->setDate( $year, $m, $d );
				$data = self::get_day_data( $dt, $schedule, $iqamah, $isha_offset );
				if ( $data ) {
					$result[] = self::to_legacy_object( $data );
				}
			}
		}

		return array( $result );
	}
}

if ( ! function_exists( 'gregoriantojd_fallback' ) ) {
	/**
	 * Pure-PHP Gregorian to Julian Day converter (does not require ext-calendar).
	 *
	 * @param int $month Month (1..12).
	 * @param int $day   Day (1..31).
	 * @param int $year  Year.
	 * @return int
	 */
	function gregoriantojd_fallback( $month, $day, $year ) {
		if ( function_exists( 'gregoriantojd' ) ) {
			return gregoriantojd( $month, $day, $year );
		}
		if ( $month <= 2 ) {
			$year--;
			$month += 12;
		}
		$a = intdiv( $year, 100 );
		$b = 2 - $a + intdiv( $a, 4 );
		return (int) ( floor( 365.25 * ( $year + 4716 ) ) + floor( 30.6001 * ( $month + 1 ) ) + $day + $b - 1524 );
	}
}
