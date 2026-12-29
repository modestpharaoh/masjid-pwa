<?php
/**
 * Zero-Code WordPress Page Embeds: [masjid_pwa], [masjid_prayers],
 * and native Gutenberg block `masjid-pwa/embed`.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Shortcodes {

	/**
	 * Allowlisted PWA view presets mapping key => relative path, label, and scrolling behavior.
	 *
	 * @return array<string, array{path: string, label: string, scrolling: string}>
	 */
	public static function allowed_views() {
		return array(
			'today'   => array(
				'path'      => 'assets/files/prayers-tables.html',
				'label'     => __( 'Today Prayer Schedule', 'masjid-pwa-manager' ),
				'scrolling' => 'no',
			),
			'app'     => array(
				'path'      => '',
				'label'     => __( 'Full Masjid PWA App', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'yearly'  => array(
				'path'      => 'assets/files/prayer-times.html',
				'label'     => __( 'Yearly Prayer Timetable', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'ramadan' => array(
				'path'      => 'assets/files/ramadan.html',
				'label'     => __( 'Ramadan Timetable', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'quran'   => array(
				'path'      => 'assets/files/quran.html',
				'label'     => __( 'Quran Reader', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'radio'   => array(
				'path'      => 'assets/files/radio.html',
				'label'     => __( 'Quran Radio & Recitations', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'azkar'   => array(
				'path'      => 'assets/files/azkar.html',
				'label'     => __( 'Azkar', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'tasbih'  => array(
				'path'      => 'assets/files/tasbih.html',
				'label'     => __( 'Digital Tasbih', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'qiblah'  => array(
				'path'      => 'assets/files/qiblah.html',
				'label'     => __( 'Qiblah Finder', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
			'donate'  => array(
				'path'      => 'assets/files/donate.html',
				'label'     => __( 'Donate', 'masjid-pwa-manager' ),
				'scrolling' => 'yes',
			),
		);
	}

	/**
	 * Register shortcodes, frontend styles, and Gutenberg block.
	 */
	public static function init() {
		add_shortcode( 'masjid_pwa', array( __CLASS__, 'render_shortcode' ) );
		add_shortcode( 'masjid_prayers', array( __CLASS__, 'render_prayers_alias' ) );
		add_action( 'init', array( __CLASS__, 'register_block' ) );
	}

	/**
	 * Register zero-build Gutenberg block `masjid-pwa/embed`.
	 */
	public static function register_block() {
		if ( ! function_exists( 'register_block_type' ) ) {
			return;
		}

		wp_register_script(
			'masjid-pwa-block-embed',
			MASJID_PWA_URL . 'admin/js/block-embed.js',
			array( 'wp-blocks', 'wp-element', 'wp-block-editor', 'wp-components' ),
			MASJID_PWA_VERSION,
			true
		);

		$views_for_js = array();
		foreach ( self::allowed_views() as $key => $info ) {
			$views_for_js[] = array(
				'value' => $key,
				'label' => $info['label'],
			);
		}
		wp_localize_script(
			'masjid-pwa-block-embed',
			'masjidPwaBlockData',
			array(
				'views'   => $views_for_js,
				'prodUrl' => Masjid_PWA_Settings::slot_url( 'prod' ),
				'devUrl'  => Masjid_PWA_Settings::slot_url( 'dev' ),
			)
		);

		wp_register_style(
			'masjid-pwa-embed',
			MASJID_PWA_URL . 'public/css/embed.css',
			array(),
			MASJID_PWA_VERSION
		);

		register_block_type(
			'masjid-pwa/embed',
			array(
				'editor_script'   => 'masjid-pwa-block-embed',
				'style'           => 'masjid-pwa-embed',
				'render_callback' => array( __CLASS__, 'render_block' ),
				'attributes'      => array(
					'view'       => array( 'type' => 'string', 'default' => 'today' ),
					'slot'       => array( 'type' => 'string', 'default' => 'prod' ),
					'height'     => array( 'type' => 'string', 'default' => '75vh' ),
					'minHeight'  => array( 'type' => 'string', 'default' => '680px' ),
					'radius'     => array( 'type' => 'string', 'default' => '12px' ),
					'openButton' => array( 'type' => 'boolean', 'default' => false ),
					'title'      => array( 'type' => 'string', 'default' => '' ),
				),
			)
		);
	}

	/**
	 * Render alias shortcode [masjid_prayers].
	 *
	 * @param array<string, mixed>|string $atts Shortcode attributes.
	 * @return string
	 */
	public static function render_prayers_alias( $atts ) {
		$atts = is_array( $atts ) ? $atts : array();
		if ( empty( $atts['view'] ) ) {
			$atts['view'] = 'today';
		}
		return self::render_shortcode( $atts );
	}

	/**
	 * Render Gutenberg block `masjid-pwa/embed`.
	 *
	 * @param array<string, mixed> $attributes Block attributes.
	 * @return string
	 */
	public static function render_block( $attributes ) {
		return self::render_shortcode(
			array(
				'view'        => $attributes['view'] ?? 'today',
				'slot'        => $attributes['slot'] ?? 'prod',
				'height'      => $attributes['height'] ?? '75vh',
				'min_height'  => $attributes['minHeight'] ?? '680px',
				'radius'      => $attributes['radius'] ?? '12px',
				'open_button' => ! empty( $attributes['openButton'] ) ? 'true' : 'false',
				'title'       => $attributes['title'] ?? '',
			)
		);
	}

	/**
	 * Render [masjid_pwa ...] iframe embed cleanly and safely.
	 *
	 * @param array<string, mixed>|string $atts Shortcode attributes.
	 * @return string
	 */
	public static function render_shortcode( $atts ) {
		$atts = shortcode_atts(
			array(
				'view'        => 'today',
				'slot'        => 'prod',
				'height'      => '75vh',
				'min_height'  => '680px',
				'radius'      => '12px',
				'open_button' => 'false',
				'title'       => '',
			),
			is_array( $atts ) ? $atts : array(),
			'masjid_pwa'
		);

		$views = self::allowed_views();
		$view  = strtolower( sanitize_key( (string) $atts['view'] ) );
		if ( ! isset( $views[ $view ] ) ) {
			$view = 'today';
		}

		$slot        = ( 'dev' === strtolower( trim( (string) $atts['slot'] ) ) ) ? 'dev' : 'prod';
		$base_url    = Masjid_PWA_Settings::slot_url( $slot );
		$target_url  = $base_url . $views[ $view ]['path'];
		$height      = self::sanitize_css_length( (string) $atts['height'], '75vh' );
		$min_height  = self::sanitize_css_length( (string) $atts['min_height'], '680px' );
		$radius      = self::sanitize_css_length( (string) $atts['radius'], '12px' );
		$open_button = in_array( strtolower( trim( (string) $atts['open_button'] ) ), array( '1', 'true', 'yes', 'on' ), true );

		$title = trim( sanitize_text_field( (string) $atts['title'] ) );
		if ( '' === $title ) {
			$app_cfg = Masjid_PWA_Release_Manager::read_slot_app_config( $slot );
			$m_name  = ! empty( $app_cfg['masjidName'] ) ? (string) $app_cfg['masjidName'] . ' — ' : '';
			$title   = $m_name . $views[ $view ]['label'];
		}

		wp_enqueue_style(
			'masjid-pwa-embed',
			MASJID_PWA_URL . 'public/css/embed.css',
			array(),
			MASJID_PWA_VERSION
		);

		$overflow  = ( 'no' === $views[ $view ]['scrolling'] ) ? 'hidden' : 'auto';
		$scrolling = $views[ $view ]['scrolling'];

		$iframe_style = sprintf(
			'width:100%%;height:%s;min-height:%s;border:none;overflow:%s;border-radius:%s;',
			esc_attr( $height ),
			esc_attr( $min_height ),
			esc_attr( $overflow ),
			esc_attr( $radius )
		);

		$html  = '<div class="masjid-pwa-embed-wrap">';
		$html .= '<iframe class="masjid-pwa-embed-frame" src="' . esc_url( $target_url ) . '" '
			. 'style="' . $iframe_style . '" '
			. 'scrolling="' . esc_attr( $scrolling ) . '" '
			. 'loading="lazy" '
			. 'allow="autoplay; fullscreen; geolocation" '
			. 'title="' . esc_attr( $title ) . '"></iframe>';

		if ( $open_button ) {
			$html .= '<a class="masjid-pwa-open-btn" href="' . esc_url( $base_url ) . '" target="_blank" rel="noopener noreferrer">'
				. esc_html__( 'Open Full App ↗', 'masjid-pwa-manager' )
				. '</a>';
		}
		$html .= '</div>';

		return $html;
	}

	/**
	 * Strictly validate CSS length values (prevents style attribute injection).
	 *
	 * @param string $value    Input CSS length.
	 * @param string $fallback Safe fallback.
	 * @return string
	 */
	private static function sanitize_css_length( $value, $fallback ) {
		$clean = trim( $value );
		if ( preg_match( '/^\d+(?:\.\d+)?(?:px|vh|dvh|svh|%|rem|em)$/', $clean ) ) {
			return $clean;
		}
		return $fallback;
	}
}
