<?php
/**
 * Hardened PWA Release Manager: Prod/Dev upload (.tar.gz / .zip), atomic swap,
 * Promote Dev -> Prod, and versioned backup/rollback.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Masjid_PWA_Release_Manager {

	const META_OPTION       = 'masjid_pwa_manager_releases_meta';
	const MAX_EXTRACTED_MB  = 60;
	const MAX_FILES_COUNT   = 3000;

	/**
	 * Strict static-asset extension allowlist (zero PHP/server scripts permitted).
	 *
	 * @return string[]
	 */
	public static function allowed_extensions() {
		return array(
			'html', 'htm', 'css', 'js', 'mjs', 'json', 'webmanifest',
			'svg', 'png', 'jpg', 'jpeg', 'webp', 'ico', 'gif',
			'woff', 'woff2', 'ttf', 'eot', 'otf',
			'mp3', 'wav', 'ogg', 'm4a',
			'txt', 'xml', 'map',
		);
	}

	/**
	 * Required files that every valid Masjid PWA package must contain.
	 *
	 * @return string[]
	 */
	public static function required_files() {
		return array(
			'index.html',
			'version.js',
			'manifest.json',
			'service_worker.js',
			'assets/data/prayers-schedule.json',
		);
	}

	/**
	 * Root storage directory under wp-content/uploads/masjid-pwa.
	 *
	 * @return string
	 */
	public static function base_dir() {
		$upload = wp_upload_dir();
		return trailingslashit( wp_normalize_path( $upload['basedir'] ) ) . 'masjid-pwa';
	}

	/**
	 * Slots parent directory.
	 *
	 * @return string
	 */
	public static function slots_dir() {
		return self::base_dir() . '/slots';
	}

	/**
	 * Staging directory (HTTP-blocked via .htaccess).
	 *
	 * @return string
	 */
	public static function staging_dir() {
		return self::base_dir() . '/staging';
	}

	/**
	 * Backups parent directory.
	 *
	 * @return string
	 */
	public static function backups_dir() {
		return self::base_dir() . '/backups';
	}

	/**
	 * Path to a specific slot ('prod' or 'dev').
	 *
	 * @param string $slot 'prod' or 'dev'.
	 * @return string
	 */
	public static function slot_dir( $slot ) {
		$slot = ( 'dev' === $slot ) ? 'dev' : 'prod';
		return self::slots_dir() . '/' . $slot;
	}

	/**
	 * Path to backups directory for a specific slot.
	 *
	 * @param string $slot 'prod' or 'dev'.
	 * @return string
	 */
	public static function slot_backups_dir( $slot ) {
		$slot = ( 'dev' === $slot ) ? 'dev' : 'prod';
		return self::backups_dir() . '/' . $slot;
	}

	/**
	 * Ensure required storage directories exist.
	 */
	public static function ensure_directories() {
		wp_mkdir_p( self::slot_dir( 'prod' ) );
		wp_mkdir_p( self::slot_dir( 'dev' ) );
		wp_mkdir_p( self::slot_backups_dir( 'prod' ) );
		wp_mkdir_p( self::slot_backups_dir( 'dev' ) );
		wp_mkdir_p( self::staging_dir() );
	}

	/**
	 * Prune orphaned staging files/directories older than 1 hour (in case a PHP worker timed out mid-upload).
	 */
	public static function cleanup_stale_staging() {
		$sdir = self::staging_dir();
		if ( ! is_dir( $sdir ) ) {
			return;
		}
		$entries = scandir( $sdir );
		if ( ! is_array( $entries ) ) {
			return;
		}
		$cutoff = time() - 3600;
		foreach ( $entries as $entry ) {
			if ( '.' === $entry || '..' === $entry || '.htaccess' === $entry || 'index.php' === $entry ) {
				continue;
			}
			$full  = trailingslashit( $sdir ) . $entry;
			$mtime = @filemtime( $full ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			if ( false !== $mtime && $mtime < $cutoff ) {
				if ( is_dir( $full ) && ! is_link( $full ) ) {
					self::rmdir_recursive( $full );
				} else {
					@unlink( $full ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				}
			}
		}
	}

	/**
	 * Read APP_VERSION from a directory's version.js.
	 *
	 * @param string $dir Directory path.
	 * @return string
	 */
	public static function read_version_from_dir( $dir ) {
		$file = trailingslashit( $dir ) . 'version.js';
		if ( ! is_file( $file ) ) {
			return '';
		}
		$content = (string) file_get_contents( $file );
		if ( preg_match( '/APP_VERSION\s*=\s*["\']([^"\']+)["\']/', $content, $m ) ) {
			return sanitize_text_field( $m[1] );
		}
		return '';
	}

	/**
	 * Read app-config.json from a slot directory if available.
	 *
	 * @param string $slot 'prod' or 'dev'.
	 * @return array<string, mixed>
	 */
	public static function read_slot_app_config( $slot = 'prod' ) {
		$file = trailingslashit( self::slot_dir( $slot ) ) . 'assets/data/app-config.json';
		if ( ! is_file( $file ) ) {
			return array();
		}
		$decoded = json_decode( (string) file_get_contents( $file ), true );
		return is_array( $decoded ) ? $decoded : array();
	}

	/**
	 * Return status metadata for a slot ('prod' or 'dev').
	 *
	 * @param string $slot 'prod' or 'dev'.
	 * @return array<string, mixed>
	 */
	public static function get_slot_info( $slot ) {
		$slot    = ( 'dev' === $slot ) ? 'dev' : 'prod';
		$dir     = self::slot_dir( $slot );
		$version = self::read_version_from_dir( $dir );
		$present = is_file( trailingslashit( $dir ) . 'index.html' );
		$meta    = get_option( self::META_OPTION, array() );
		$smeta   = ( is_array( $meta ) && isset( $meta[ $slot ] ) && is_array( $meta[ $slot ] ) ) ? $meta[ $slot ] : array();
		$app_cfg = $present ? self::read_slot_app_config( $slot ) : array();

		return array(
			'slot'         => $slot,
			'installed'    => $present,
			'version'      => $version,
			'masjid_name'  => isset( $app_cfg['masjidName'] ) ? (string) $app_cfg['masjidName'] : '',
			'timezone'     => isset( $app_cfg['masjidTimeZone'] ) ? (string) $app_cfg['masjidTimeZone'] : '',
			'url'          => Masjid_PWA_Settings::slot_url( $slot ),
			'deployed_at'  => $smeta['deployed_at'] ?? '',
			'deployed_by'  => $smeta['deployed_by'] ?? '',
			'source_label' => $smeta['source_label'] ?? '',
			'backups'      => self::list_backups( $slot ),
		);
	}

	/**
	 * List backups for a slot sorted newest first.
	 *
	 * @param string $slot 'prod' or 'dev'.
	 * @return array<int, array<string, string>>
	 */
	public static function list_backups( $slot ) {
		$bdir = self::slot_backups_dir( $slot );
		if ( ! is_dir( $bdir ) ) {
			return array();
		}
		$entries = scandir( $bdir );
		if ( ! is_array( $entries ) ) {
			return array();
		}

		$list = array();
		foreach ( $entries as $entry ) {
			if ( '.' === $entry || '..' === $entry ) {
				continue;
			}
			$full = trailingslashit( $bdir ) . $entry;
			if ( ! is_dir( $full ) ) {
				continue;
			}
			$list[] = array(
				'id'      => $entry,
				'version' => self::read_version_from_dir( $full ) ?: 'unknown',
				'mtime'   => gmdate( 'Y-m-d H:i:s', (int) filemtime( $full ) ) . ' UTC',
			);
		}

		usort(
			$list,
			function ( $a, $b ) {
				return strcmp( $b['id'], $a['id'] );
			}
		);
		return $list;
	}

	/**
	 * Validate, safely extract, and atomically deploy an uploaded PWA archive.
	 *
	 * @param string               $slot 'prod' or 'dev'.
	 * @param array<string, mixed> $file Entry from $_FILES.
	 * @return array<string, mixed>|WP_Error
	 */
	public static function deploy_uploaded_archive( $slot, $file ) {
		$slot = ( 'dev' === $slot ) ? 'dev' : 'prod';
		self::ensure_directories();
		self::cleanup_stale_staging();
		Masjid_PWA_Htaccess_Manager::sync_staging_htaccess();

		if ( empty( $file ) || ! isset( $file['tmp_name'], $file['name'] ) ) {
			return new WP_Error( 'no_file', __( 'No archive file was uploaded.', 'masjid-pwa-manager' ) );
		}
		if ( ! empty( $file['error'] ) && UPLOAD_ERR_OK !== (int) $file['error'] ) {
			return new WP_Error( 'upload_error', self::upload_error_message( (int) $file['error'] ) );
		}
		if ( ! is_uploaded_file( $file['tmp_name'] ) ) {
			return new WP_Error( 'invalid_upload', __( 'Invalid uploaded file.', 'masjid-pwa-manager' ) );
		}

		$orig_name = sanitize_file_name( (string) $file['name'] );
		$lower     = strtolower( $orig_name );
		if ( preg_match( '/\.(tar\.gz|tgz)$/', $lower ) ) {
			$format = 'targz';
			$ext    = '.tar.gz';
		} elseif ( preg_match( '/\.zip$/', $lower ) ) {
			$format = 'zip';
			$ext    = '.zip';
		} else {
			return new WP_Error(
				'unsupported_format',
				__( 'Unsupported archive format. Please upload a .tar.gz, .tgz, or .zip PWA package.', 'masjid-pwa-manager' )
			);
		}

		$staging_base = self::staging_dir() . '/job-' . wp_generate_password( 12, false, false );
		$tmp_archive  = $staging_base . '-archive' . $ext;
		$extract_dir  = $staging_base . '/extracted';

		if ( ! wp_mkdir_p( $extract_dir ) ) {
			return new WP_Error( 'staging_mkdir', __( 'Failed to create staging directory under wp-content/uploads/masjid-pwa/.', 'masjid-pwa-manager' ) );
		}

		try {
			if ( ! @copy( $file['tmp_name'], $tmp_archive ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				return new WP_Error( 'copy_failed', __( 'Failed to stage uploaded archive.', 'masjid-pwa-manager' ) );
			}

			$extract_res = ( 'targz' === $format )
				? self::safe_extract_targz( $tmp_archive, $extract_dir )
				: self::safe_extract_zip( $tmp_archive, $extract_dir );

			if ( is_wp_error( $extract_res ) ) {
				return $extract_res;
			}

			$pwa_root = self::detect_pwa_root( $extract_dir );
			if ( is_wp_error( $pwa_root ) ) {
				return $pwa_root;
			}

			$swap_res = self::atomic_deploy_from_dir( $slot, $pwa_root, 'Uploaded: ' . $orig_name );
			return $swap_res;
		} finally {
			if ( file_exists( $tmp_archive ) ) {
				@unlink( $tmp_archive ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			}
			self::rmdir_recursive( $staging_base );
		}
	}

	/**
	 * Safely extract a .tar.gz / .tgz archive entry-by-entry with strict allowlist,
	 * streaming gunzip decompression cap (anti gzip-bomb), Phar-stub rejection, and 64 KB chunked writes.
	 *
	 * @param string $archive_path Path ending in .tar.gz.
	 * @param string $dest_dir     Clean empty staging directory.
	 * @return true|WP_Error
	 */
	private static function safe_extract_targz( $archive_path, $dest_dir ) {
		if ( ! class_exists( 'PharData' ) || ! function_exists( 'gzopen' ) ) {
			return new WP_Error( 'no_phar', __( 'PHP Phar/zlib extension is unavailable on this server. Upload a .zip archive instead.', 'masjid-pwa-manager' ) );
		}

		$max_bytes = self::MAX_EXTRACTED_MB * 1024 * 1024;
		$tar_path  = preg_replace( '/\.(tar\.gz|tgz)$/i', '.tar', $archive_path );
		if ( $tar_path === $archive_path ) {
			$tar_path = $archive_path . '.tar';
		}

		// 1. Stream-gunzip .tar.gz -> .tar while enforcing size ceiling & scanning for Phar stubs.
		$gz = @gzopen( $archive_path, 'rb' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		if ( ! $gz ) {
			return new WP_Error( 'gz_open_failed', __( 'Could not open gzip stream for .tar.gz archive.', 'masjid-pwa-manager' ) );
		}
		$tar_out = @fopen( $tar_path, 'wb' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		if ( ! $tar_out ) {
			gzclose( $gz );
			return new WP_Error( 'tar_stage_failed', __( 'Failed creating temporary .tar file.', 'masjid-pwa-manager' ) );
		}

		$decompressed = 0;
		$tail_carry   = '';
		$tar_cap      = $max_bytes + ( 4 * 1024 * 1024 ); // Allow small tar header overhead.
		while ( ! gzeof( $gz ) ) {
			$chunk = gzread( $gz, 65536 );
			if ( false === $chunk ) {
				gzclose( $gz );
				fclose( $tar_out );
				@unlink( $tar_path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				return new WP_Error( 'gz_read_failed', __( 'Corrupted gzip stream in .tar.gz archive.', 'masjid-pwa-manager' ) );
			}
			if ( '' === $chunk ) {
				break;
			}
			$decompressed += strlen( $chunk );
			if ( $decompressed > $tar_cap ) {
				gzclose( $gz );
				fclose( $tar_out );
				@unlink( $tar_path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				return new WP_Error( 'archive_too_large', __( 'Decompressed archive exceeds maximum allowed size limit (60 MB).', 'masjid-pwa-manager' ) );
			}
			// Block disguised executable Phar archives (__HALT_COMPILER) before PharData opens the tar.
			$window = $tail_carry . $chunk;
			if ( false !== stripos( $window, '__HALT_COMPILER' ) ) {
				gzclose( $gz );
				fclose( $tar_out );
				@unlink( $tar_path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				return new WP_Error( 'phar_stub_blocked', __( 'Security block: PHP Phar stubs are not permitted in PWA archives.', 'masjid-pwa-manager' ) );
			}
			$tail_carry = substr( $chunk, -32 );
			if ( false === fwrite( $tar_out, $chunk ) ) {
				gzclose( $gz );
				fclose( $tar_out );
				@unlink( $tar_path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				return new WP_Error( 'tar_write_failed', __( 'Failed writing temporary .tar stream.', 'masjid-pwa-manager' ) );
			}
		}
		gzclose( $gz );
		fclose( $tar_out );

		$phar     = null;
		$iterator = null;
		try {
			$phar       = new PharData( $tar_path );
			$iterator   = new RecursiveIteratorIterator( $phar, RecursiveIteratorIterator::SELF_FIRST );
			$total_size = 0;
			$file_count = 0;
			$allowed    = self::allowed_extensions();
			$base_uri   = 'phar://' . wp_normalize_path( $tar_path ) . '/';

			foreach ( $iterator as $item ) {
				/** @var PharFileInfo $item */
				$raw_path = wp_normalize_path( $item->getPathname() );
				if ( 0 === strpos( $raw_path, $base_uri ) ) {
					$rel = substr( $raw_path, strlen( $base_uri ) );
				} else {
					$rel = $iterator->getSubPathname();
				}
				$rel = self::validate_archive_rel_path( $rel );
				if ( is_wp_error( $rel ) ) {
					return $rel;
				}
				if ( '' === $rel ) {
					continue;
				}

				if ( $item->isLink() ) {
					return new WP_Error( 'symlink_blocked', __( 'Security block: symlinks are not allowed in PWA archives.', 'masjid-pwa-manager' ) );
				}

				$target = trailingslashit( $dest_dir ) . $rel;
				if ( $item->isDir() ) {
					wp_mkdir_p( $target );
					continue;
				}

				$file_count++;
				if ( $file_count > self::MAX_FILES_COUNT ) {
					return new WP_Error( 'too_many_files', __( 'Archive exceeds maximum allowed file count.', 'masjid-pwa-manager' ) );
				}

				$ext_check = self::validate_file_extension( $rel, $allowed );
				if ( is_wp_error( $ext_check ) ) {
					return $ext_check;
				}

				wp_mkdir_p( dirname( $target ) );
				$in = @fopen( $item->getPathname(), 'rb' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				if ( ! $in ) {
					return new WP_Error( 'read_failed', sprintf( 'Failed reading archive entry: %s', $rel ) );
				}
				$out = @fopen( $target, 'wb' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				if ( ! $out ) {
					fclose( $in );
					return new WP_Error( 'write_failed', sprintf( 'Failed writing extracted file: %s', $rel ) );
				}

				while ( ! feof( $in ) ) {
					$buf = fread( $in, 65536 );
					if ( false === $buf ) {
						break;
					}
					$total_size += strlen( $buf );
					if ( $total_size > $max_bytes ) {
						fclose( $in );
						fclose( $out );
						return new WP_Error( 'archive_too_large', __( 'Extracted archive exceeds maximum allowed size limit (60 MB).', 'masjid-pwa-manager' ) );
					}
					fwrite( $out, $buf );
				}
				fclose( $in );
				fclose( $out );
				@chmod( $target, 0644 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			}
		} catch ( Exception $e ) {
			return new WP_Error( 'targz_error', __( 'Failed to read .tar.gz archive: ', 'masjid-pwa-manager' ) . $e->getMessage() );
		} finally {
			unset( $iterator, $phar );
			if ( file_exists( $tar_path ) ) {
				@unlink( $tar_path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			}
		}

		return true;
	}

	/**
	 * Safely extract a .zip archive entry-by-entry with strict allowlist.
	 *
	 * @param string $archive_path Path to .zip file.
	 * @param string $dest_dir     Clean empty staging directory.
	 * @return true|WP_Error
	 */
	private static function safe_extract_zip( $archive_path, $dest_dir ) {
		if ( ! class_exists( 'ZipArchive' ) ) {
			return new WP_Error( 'no_zip', __( 'PHP ZipArchive extension is unavailable on this server. Upload a .tar.gz archive instead.', 'masjid-pwa-manager' ) );
		}

		$zip = new ZipArchive();
		if ( true !== $zip->open( $archive_path ) ) {
			return new WP_Error( 'zip_open_failed', __( 'Could not open .zip archive.', 'masjid-pwa-manager' ) );
		}

		$max_bytes  = self::MAX_EXTRACTED_MB * 1024 * 1024;
		$total_size = 0;
		$file_count = 0;
		$allowed    = self::allowed_extensions();

		try {
			for ( $i = 0; $i < $zip->numFiles; $i++ ) {
				$stat = $zip->statIndex( $i );
				if ( ! is_array( $stat ) ) {
					continue;
				}
				$raw_name = (string) $stat['name'];

				// Detect Unix symlink mode bits in external_attributes.
				$opsys = 0;
				$attr  = 0;
				if ( $zip->getExternalAttributesIndex( $i, $opsys, $attr ) && 3 === $opsys ) {
					$unix_mode = ( $attr >> 16 ) & 0170000;
					if ( 0120000 === $unix_mode ) {
						return new WP_Error( 'symlink_blocked', __( 'Security block: symlinks are not allowed in PWA archives.', 'masjid-pwa-manager' ) );
					}
				}

				$is_dir = ( '/' === substr( $raw_name, -1 ) );
				$rel    = self::validate_archive_rel_path( $raw_name );
				if ( is_wp_error( $rel ) ) {
					return $rel;
				}
				if ( '' === $rel ) {
					continue;
				}

				$target = trailingslashit( $dest_dir ) . $rel;
				if ( $is_dir ) {
					wp_mkdir_p( $target );
					continue;
				}

				$file_count++;
				if ( $file_count > self::MAX_FILES_COUNT ) {
					return new WP_Error( 'too_many_files', __( 'Archive exceeds maximum allowed file count.', 'masjid-pwa-manager' ) );
				}

				$ext_check = self::validate_file_extension( $rel, $allowed );
				if ( is_wp_error( $ext_check ) ) {
					return $ext_check;
				}

				$stream = $zip->getStream( $raw_name );
				if ( ! $stream ) {
					return new WP_Error( 'zip_read_failed', sprintf( 'Failed reading zip entry: %s', $rel ) );
				}

				wp_mkdir_p( dirname( $target ) );
				$out = fopen( $target, 'wb' );
				if ( ! $out ) {
					fclose( $stream );
					return new WP_Error( 'write_failed', sprintf( 'Failed writing extracted file: %s', $rel ) );
				}

				while ( ! feof( $stream ) ) {
					$chunk = fread( $stream, 65536 );
					if ( false === $chunk ) {
						break;
					}
					$total_size += strlen( $chunk );
					if ( $total_size > $max_bytes ) {
						fclose( $stream );
						fclose( $out );
						return new WP_Error( 'archive_too_large', __( 'Extracted archive exceeds maximum allowed size limit (60 MB).', 'masjid-pwa-manager' ) );
					}
					fwrite( $out, $chunk );
				}
				fclose( $stream );
				fclose( $out );
				@chmod( $target, 0644 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			}
		} finally {
			$zip->close();
		}

		return true;
	}

	/**
	 * Sanitize & validate a relative path inside an archive (anti Zip-Slip).
	 *
	 * @param string $raw Raw archive path.
	 * @return string|WP_Error
	 */
	private static function validate_archive_rel_path( $raw ) {
		if ( false !== strpos( $raw, "\0" ) ) {
			return new WP_Error( 'null_byte', __( 'Security block: invalid null byte in archive path.', 'masjid-pwa-manager' ) );
		}
		$clean = str_replace( '\\', '/', $raw );
		$clean = preg_replace( '#^\./+#', '', $clean );
		$clean = trim( (string) $clean, '/' );

		if ( '' === $clean || '.' === $clean ) {
			return '';
		}
		if ( 0 === strpos( $raw, '/' ) || preg_match( '/^[a-zA-Z]:/', $raw ) ) {
			return new WP_Error( 'abs_path', __( 'Security block: absolute paths are not allowed in archives.', 'masjid-pwa-manager' ) );
		}

		$parts = explode( '/', $clean );
		foreach ( $parts as $part ) {
			if ( '..' === $part || '' === $part ) {
				return new WP_Error( 'path_traversal', __( 'Security block: path traversal detected in archive.', 'masjid-pwa-manager' ) );
			}
			// Skip macOS metadata folders silently.
			if ( '__MACOSX' === $part || '.DS_Store' === $part ) {
				return '';
			}
		}

		return implode( '/', $parts );
	}

	/**
	 * Reject server-executable/config files and enforce static allowlist.
	 *
	 * @param string   $rel     Validated relative path.
	 * @param string[] $allowed Allowed lowercase extensions.
	 * @return true|WP_Error
	 */
	private static function validate_file_extension( $rel, $allowed ) {
		$base = strtolower( basename( $rel ) );
		if ( 0 === strpos( $base, '.' ) ) {
			return new WP_Error(
				'dotfile_blocked',
				sprintf(
					/* translators: %s: filename */
					__( 'Security block: hidden/config file not allowed in PWA archive (%s).', 'masjid-pwa-manager' ),
					$rel
				)
			);
		}
		// Reject double-extension PHP/executable tricks anywhere in filename segments (e.g. foo.php.png).
		if ( preg_match( '/\.(?:php[0-9]?|pht|phtml|phar|phps|htaccess|htpasswd|ini|sh|bash|cgi|pl|py|rb|asp|aspx|jsp|exe|dll|so)(?:\.|$)/i', $base ) ) {
			return new WP_Error(
				'exec_blocked',
				sprintf(
					/* translators: %s: filename */
					__( 'Security block: executable or server config file rejected (%s).', 'masjid-pwa-manager' ),
					$rel
				)
			);
		}

		$ext = strtolower( pathinfo( $base, PATHINFO_EXTENSION ) );
		if ( '' === $ext || ! in_array( $ext, $allowed, true ) ) {
			return new WP_Error(
				'ext_not_allowed',
				sprintf(
					/* translators: 1: extension, 2: path */
					__( 'File type ".%1$s" is not permitted in static PWA packages (%2$s).', 'masjid-pwa-manager' ),
					$ext,
					$rel
				)
			);
		}

		return true;
	}

	/**
	 * Locate PWA root inside extracted directory (supports root files or single wrapper folder like masjid-pwa/).
	 *
	 * @param string $extract_dir Staging extraction directory.
	 * @return string|WP_Error
	 */
	private static function detect_pwa_root( $extract_dir ) {
		$candidate = $extract_dir;
		if ( ! is_file( trailingslashit( $candidate ) . 'index.html' ) ) {
			$items = array_values(
				array_filter(
					scandir( $extract_dir ) ?: array(),
					function ( $name ) use ( $extract_dir ) {
						return '.' !== $name && '..' !== $name && is_dir( trailingslashit( $extract_dir ) . $name );
					}
				)
			);
			if ( 1 === count( $items ) ) {
				$candidate = trailingslashit( $extract_dir ) . $items[0];
			}
		}

		$missing = array();
		foreach ( self::required_files() as $req ) {
			if ( ! is_file( trailingslashit( $candidate ) . $req ) ) {
				$missing[] = $req;
			}
		}
		if ( ! empty( $missing ) ) {
			return new WP_Error(
				'invalid_pwa_package',
				sprintf(
					/* translators: %s: comma-separated missing files */
					__( 'Invalid Masjid PWA package. Missing required file(s): %s', 'masjid-pwa-manager' ),
					implode( ', ', $missing )
				)
			);
		}

		return $candidate;
	}

	/**
	 * Atomically back up current slot and move validated directory into live slot.
	 *
	 * @param string $slot         'prod' or 'dev'.
	 * @param string $source_dir   Validated staging directory (moved, not copied).
	 * @param string $source_label Human label (e.g. 'Uploaded: ...' or 'Promoted from Dev').
	 * @return array<string, mixed>|WP_Error
	 */
	private static function atomic_deploy_from_dir( $slot, $source_dir, $source_label ) {
		$slot        = ( 'dev' === $slot ) ? 'dev' : 'prod';
		$target_dir  = self::slot_dir( $slot );
		$new_version = self::read_version_from_dir( $source_dir ) ?: 'unknown';
		$backed_up   = '';

		// Move existing live slot into timestamped backup if it contains an installed PWA.
		if ( is_dir( $target_dir ) ) {
			if ( is_file( trailingslashit( $target_dir ) . 'index.html' ) ) {
				$old_ver   = self::read_version_from_dir( $target_dir ) ?: 'unknown';
				$safe_ver  = preg_replace( '/[^a-zA-Z0-9._-]/', '_', $old_ver );
				$backup_id = gmdate( 'Ymd-His' ) . '-v' . $safe_ver;
				$dest_bak  = trailingslashit( self::slot_backups_dir( $slot ) ) . $backup_id;
				if ( file_exists( $dest_bak ) ) {
					$dest_bak .= '-' . wp_generate_password( 4, false, false );
				}
				wp_mkdir_p( self::slot_backups_dir( $slot ) );
				if ( ! @rename( $target_dir, $dest_bak ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
					return new WP_Error( 'backup_move_failed', __( 'Failed to back up existing slot before swap.', 'masjid-pwa-manager' ) );
				}
				$backed_up = basename( $dest_bak );
			} else {
				self::rmdir_recursive( $target_dir );
			}
		}

		if ( ! @rename( $source_dir, $target_dir ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			// Attempt immediate recovery from backup if swap failed.
			if ( '' !== $backed_up ) {
				@rename( trailingslashit( self::slot_backups_dir( $slot ) ) . $backed_up, $target_dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			}
			return new WP_Error( 'swap_failed', __( 'Failed to move staged PWA into live slot.', 'masjid-pwa-manager' ) );
		}

		self::prune_backups( $slot );
		self::record_deploy_meta( $slot, $new_version, $source_label );
		Masjid_PWA_Htaccess_Manager::sync_all();

		if ( 'prod' === $slot ) {
			Masjid_PWA_Legacy_Rest_API::on_data_changed();
		}

		return array(
			'slot'      => $slot,
			'version'   => $new_version,
			'backup_id' => $backed_up,
			'info'      => self::get_slot_info( $slot ),
		);
	}

	/**
	 * Promote current Dev slot to Production atomically (replaces update-web-app.sh).
	 *
	 * @return array<string, mixed>|WP_Error
	 */
	public static function promote_dev_to_prod() {
		$dev_dir = self::slot_dir( 'dev' );
		if ( ! is_file( trailingslashit( $dev_dir ) . 'index.html' ) ) {
			return new WP_Error( 'dev_empty', __( 'Development slot does not have an installed PWA to promote.', 'masjid-pwa-manager' ) );
		}

		self::ensure_directories();
		Masjid_PWA_Htaccess_Manager::sync_staging_htaccess();
		$dev_version = self::read_version_from_dir( $dev_dir ) ?: 'unknown';
		$staging     = self::staging_dir() . '/promote-' . wp_generate_password( 12, false, false );

		try {
			if ( ! self::copy_dir_recursive( $dev_dir, $staging ) ) {
				return new WP_Error( 'promote_copy_failed', __( 'Failed copying Dev slot for promotion.', 'masjid-pwa-manager' ) );
			}
			$validated = self::detect_pwa_root( $staging );
			if ( is_wp_error( $validated ) ) {
				return $validated;
			}
			return self::atomic_deploy_from_dir( 'prod', $validated, 'Promoted from Dev (v' . $dev_version . ')' );
		} finally {
			self::rmdir_recursive( $staging );
		}
	}

	/**
	 * Roll back a slot to a saved backup ID.
	 *
	 * @param string $slot      'prod' or 'dev'.
	 * @param string $backup_id Backup folder name.
	 * @return array<string, mixed>|WP_Error
	 */
	public static function rollback( $slot, $backup_id ) {
		$slot      = ( 'dev' === $slot ) ? 'dev' : 'prod';
		$backup_id = trim( (string) $backup_id );
		if ( ! preg_match( '/^[a-zA-Z0-9._-]+$/', $backup_id ) || '..' === $backup_id ) {
			return new WP_Error( 'invalid_backup_id', __( 'Invalid backup identifier.', 'masjid-pwa-manager' ) );
		}

		$src = trailingslashit( self::slot_backups_dir( $slot ) ) . $backup_id;
		if ( ! is_dir( $src ) || ! is_file( trailingslashit( $src ) . 'index.html' ) ) {
			return new WP_Error( 'backup_not_found', __( 'Selected backup was not found.', 'masjid-pwa-manager' ) );
		}

		self::ensure_directories();
		Masjid_PWA_Htaccess_Manager::sync_staging_htaccess();
		$staging = self::staging_dir() . '/rollback-' . wp_generate_password( 12, false, false );
		try {
			if ( ! self::copy_dir_recursive( $src, $staging ) ) {
				return new WP_Error( 'rollback_copy_failed', __( 'Failed copying backup for rollback.', 'masjid-pwa-manager' ) );
			}
			return self::atomic_deploy_from_dir( $slot, $staging, 'Rolled back to ' . $backup_id );
		} finally {
			self::rmdir_recursive( $staging );
		}
	}

	/**
	 * Delete a saved backup folder.
	 *
	 * @param string $slot      'prod' or 'dev'.
	 * @param string $backup_id Backup folder name.
	 * @return bool|WP_Error
	 */
	public static function delete_backup( $slot, $backup_id ) {
		$slot      = ( 'dev' === $slot ) ? 'dev' : 'prod';
		$backup_id = trim( (string) $backup_id );
		if ( ! preg_match( '/^[a-zA-Z0-9._-]+$/', $backup_id ) || '..' === $backup_id ) {
			return new WP_Error( 'invalid_backup_id', __( 'Invalid backup identifier.', 'masjid-pwa-manager' ) );
		}
		$target = trailingslashit( self::slot_backups_dir( $slot ) ) . $backup_id;
		if ( ! is_dir( $target ) ) {
			return new WP_Error( 'backup_not_found', __( 'Backup not found.', 'masjid-pwa-manager' ) );
		}
		self::rmdir_recursive( $target );
		return true;
	}

	/**
	 * Prune older backups exceeding configured retention count.
	 *
	 * @param string $slot 'prod' or 'dev'.
	 */
	private static function prune_backups( $slot ) {
		$keep = max( 1, (int) Masjid_PWA_Settings::get( 'backup_retention', 5 ) );
		$list = self::list_backups( $slot );
		if ( count( $list ) <= $keep ) {
			return;
		}
		$to_delete = array_slice( $list, $keep );
		foreach ( $to_delete as $item ) {
			self::rmdir_recursive( trailingslashit( self::slot_backups_dir( $slot ) ) . $item['id'] );
		}
	}

	/**
	 * Record release metadata in wp_options.
	 *
	 * @param string $slot         'prod' or 'dev'.
	 * @param string $version      Deployed version.
	 * @param string $source_label Source description.
	 */
	private static function record_deploy_meta( $slot, $version, $source_label ) {
		$meta = get_option( self::META_OPTION, array() );
		if ( ! is_array( $meta ) ) {
			$meta = array();
		}
		$user          = wp_get_current_user();
		$meta[ $slot ] = array(
			'version'      => $version,
			'deployed_at'  => gmdate( 'Y-m-d H:i:s' ) . ' UTC',
			'deployed_by'  => ( $user && $user->exists() ) ? $user->user_login : 'system',
			'source_label' => sanitize_text_field( $source_label ),
		);
		update_option( self::META_OPTION, $meta, false );
	}

	/**
	 * Recursively copy directory contents (without following symlinks).
	 *
	 * @param string $src Source directory.
	 * @param string $dst Destination directory.
	 * @return bool
	 */
	public static function copy_dir_recursive( $src, $dst ) {
		if ( ! wp_mkdir_p( $dst ) ) {
			return false;
		}
		$entries = scandir( $src );
		if ( ! is_array( $entries ) ) {
			return false;
		}
		foreach ( $entries as $entry ) {
			if ( '.' === $entry || '..' === $entry ) {
				continue;
			}
			$from = trailingslashit( $src ) . $entry;
			$to   = trailingslashit( $dst ) . $entry;
			if ( is_link( $from ) ) {
				continue;
			}
			if ( is_dir( $from ) ) {
				if ( ! self::copy_dir_recursive( $from, $to ) ) {
					return false;
				}
			} elseif ( ! @copy( $from, $to ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				return false;
			}
		}
		return true;
	}

	/**
	 * Recursively delete a directory.
	 *
	 * @param string $dir Target directory.
	 */
	public static function rmdir_recursive( $dir ) {
		if ( ! is_dir( $dir ) ) {
			return;
		}
		$entries = scandir( $dir );
		if ( is_array( $entries ) ) {
			foreach ( $entries as $entry ) {
				if ( '.' === $entry || '..' === $entry ) {
					continue;
				}
				$path = trailingslashit( $dir ) . $entry;
				if ( is_dir( $path ) && ! is_link( $path ) ) {
					self::rmdir_recursive( $path );
				} else {
					@unlink( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				}
			}
		}
		@rmdir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	}

	/**
	 * Human-readable PHP upload error message.
	 *
	 * @param int $code PHP UPLOAD_ERR_* code.
	 * @return string
	 */
	private static function upload_error_message( $code ) {
		switch ( $code ) {
			case UPLOAD_ERR_INI_SIZE:
			case UPLOAD_ERR_FORM_SIZE:
				return sprintf(
					/* translators: %s: upload_max_filesize */
					__( 'Uploaded file exceeds PHP upload_max_filesize (%s). Increase upload_max_filesize and post_max_size in php.ini.', 'masjid-pwa-manager' ),
					ini_get( 'upload_max_filesize' )
				);
			case UPLOAD_ERR_PARTIAL:
				return __( 'The file was only partially uploaded. Please try again.', 'masjid-pwa-manager' );
			case UPLOAD_ERR_NO_FILE:
				return __( 'No file was selected.', 'masjid-pwa-manager' );
			default:
				return sprintf( __( 'File upload failed (error code %d).', 'masjid-pwa-manager' ), $code );
		}
	}
}
