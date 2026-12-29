<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$settings   = Masjid_PWA_Settings::get_all();
$role_mx    = Masjid_PWA_Capabilities::get_role_matrix();
$cap_labels = Masjid_PWA_Capabilities::delegatable_caps();
$diag       = Masjid_PWA_Htaccess_Manager::get_diagnostics();
$rest_base  = rest_url( 'dpt/v1/prayertime' );
$shortcodes = array(
	'[masjid_pwa]'                                           => __( 'Today Prayer Schedule (default)', 'masjid-pwa-manager' ),
	'[masjid_prayers]'                                       => __( 'Alias for Today Prayer Schedule', 'masjid-pwa-manager' ),
	'[masjid_pwa view="today" open_button="true"]'           => __( 'Today Schedule + "Open Full App" button', 'masjid-pwa-manager' ),
	'[masjid_pwa view="app" height="85vh"]'                  => __( 'Full Masjid PWA App', 'masjid-pwa-manager' ),
	'[masjid_pwa view="yearly" height="85vh"]'               => __( 'Yearly Prayer Timetable', 'masjid-pwa-manager' ),
	'[masjid_pwa view="ramadan" height="85vh"]'              => __( 'Ramadan Timetable', 'masjid-pwa-manager' ),
	'[masjid_pwa view="quran" height="85vh"]'                => __( 'Quran Reader', 'masjid-pwa-manager' ),
	'[masjid_pwa view="radio" height="80vh"]'                => __( 'Quran Radio & Recitations', 'masjid-pwa-manager' ),
	'[masjid_pwa view="today" slot="dev"]'                   => __( 'Embed Development/Staging Slot', 'masjid-pwa-manager' ),
);
?>
<div class="wrap mpwa-wrap">
	<div class="mpwa-header">
		<h1>⚙️ <?php esc_html_e( 'Masjid PWA — Settings, Permissions & Diagnostics', 'masjid-pwa-manager' ); ?></h1>
		<button type="button" class="button button-primary" id="mpwaSaveSettingsBtn">
			💾 <?php esc_html_e( 'Save All Settings', 'masjid-pwa-manager' ); ?>
		</button>
	</div>

	<div id="mpwaSettingsNotice" style="display:none;"></div>

	<?php if ( ! empty( $diag['dpt_plugin_conflict'] ) ) : ?>
		<div class="mpwa-notice warn">
			⚠️ <?php esc_html_e( 'The legacy "Daily Prayer Time" plugin is active and may also register /wp-json/dpt/v1/prayertime. Deactivate it or disable this plugin\'s Legacy API below to avoid route conflicts.', 'masjid-pwa-manager' ); ?>
		</div>
	<?php endif; ?>

	<form id="mpwaSettingsForm">
		<!-- 1. Paths & Serving -->
		<div class="mpwa-card">
			<div class="mpwa-card-header">
				<h2>🌐 <?php esc_html_e( 'PWA Serving Paths & Headers', 'masjid-pwa-manager' ); ?></h2>
			</div>
			<div class="mpwa-form-grid">
				<div class="mpwa-field">
					<label for="mpwa_prod_slug"><?php esc_html_e( 'Production URL Slug', 'masjid-pwa-manager' ); ?></label>
					<input type="text" id="mpwa_prod_slug" name="prod_slug" value="<?php echo esc_attr( $settings['prod_slug'] ); ?>">
					<p class="description"><?php esc_html_e( 'Example: prayers-web-app -> https://your-site/prayers-web-app/', 'masjid-pwa-manager' ); ?></p>
				</div>
				<div class="mpwa-field">
					<label for="mpwa_dev_slug"><?php esc_html_e( 'Development / Staging URL Slug', 'masjid-pwa-manager' ); ?></label>
					<input type="text" id="mpwa_dev_slug" name="dev_slug" value="<?php echo esc_attr( $settings['dev_slug'] ); ?>">
					<p class="description"><?php esc_html_e( 'Example: masjid-pwa-dev (or your custom staging path)', 'masjid-pwa-manager' ); ?></p>
				</div>
				<div class="mpwa-field">
					<label for="mpwa_backup_retention"><?php esc_html_e( 'Backups Kept Per Slot', 'masjid-pwa-manager' ); ?></label>
					<input type="number" id="mpwa_backup_retention" name="backup_retention" min="1" max="20" value="<?php echo esc_attr( (string) $settings['backup_retention'] ); ?>">
				</div>
				<div class="mpwa-field">
					<label for="mpwa_cors_origin"><?php esc_html_e( 'CORS Access-Control-Allow-Origin', 'masjid-pwa-manager' ); ?></label>
					<input type="text" id="mpwa_cors_origin" name="cors_origin" value="<?php echo esc_attr( $settings['cors_origin'] ); ?>">
					<p class="description"><?php esc_html_e( 'Keep * so Android Capacitor apps & external embeds can fetch app-config JSONs.', 'masjid-pwa-manager' ); ?></p>
				</div>
			</div>
			<p>
				<label><input type="checkbox" name="dev_enabled" <?php checked( ! empty( $settings['dev_enabled'] ) ); ?>> <?php esc_html_e( 'Enable Development / Staging URL rewrite', 'masjid-pwa-manager' ); ?></label><br>
				<label><input type="checkbox" name="cors_enabled" <?php checked( ! empty( $settings['cors_enabled'] ) ); ?>> <?php esc_html_e( 'Send CORS headers on wp-content/app-config/*.json and /wp-json/dpt/v1/prayertime', 'masjid-pwa-manager' ); ?></label>
			</p>
		</div>

		<!-- 2. Legacy Prayer API -->
		<div class="mpwa-card">
			<div class="mpwa-card-header">
				<h2>📡 <?php esc_html_e( 'Legacy Prayer API (/wp-json/dpt/v1/prayertime)', 'masjid-pwa-manager' ); ?></h2>
			</div>
			<div class="mpwa-form-grid">
				<div class="mpwa-field">
					<label for="mpwa_timezone_override"><?php esc_html_e( 'Timezone Override (Optional)', 'masjid-pwa-manager' ); ?></label>
					<input type="text" id="mpwa_timezone_override" name="timezone_override" value="<?php echo esc_attr( $settings['timezone_override'] ); ?>" placeholder="Auto (<?php echo esc_attr( Masjid_PWA_Prayer_Calculator::resolve_timezone()->getName() ); ?>)">
					<p class="description"><?php esc_html_e( 'Leave blank to auto-read masjidTimeZone from Prod PWA app-config.json (or WP timezone).', 'masjid-pwa-manager' ); ?></p>
				</div>
				<div class="mpwa-field">
					<label for="mpwa_isha_offset"><?php esc_html_e( 'Summer Combined Isha Offset (minutes after Maghrib Iqamah)', 'masjid-pwa-manager' ); ?></label>
					<input type="number" id="mpwa_isha_offset" name="isha_maghrib_offset" min="0" max="60" value="<?php echo esc_attr( (string) $settings['isha_maghrib_offset'] ); ?>">
				</div>
				<div class="mpwa-field">
					<label for="mpwa_max_iqamah"><?php esc_html_e( 'Max Iqamah Rules', 'masjid-pwa-manager' ); ?></label>
					<input type="number" id="mpwa_max_iqamah" name="max_iqamah_rules" min="5" max="100" value="<?php echo esc_attr( (string) $settings['max_iqamah_rules'] ); ?>">
				</div>
				<div class="mpwa-field">
					<label for="mpwa_max_notifs"><?php esc_html_e( 'Max Announcements', 'masjid-pwa-manager' ); ?></label>
					<input type="number" id="mpwa_max_notifs" name="max_notifications" min="5" max="100" value="<?php echo esc_attr( (string) $settings['max_notifications'] ); ?>">
				</div>
			</div>
			<p>
				<label><input type="checkbox" name="legacy_api_enabled" <?php checked( ! empty( $settings['legacy_api_enabled'] ) ); ?>> <?php esc_html_e( 'Enable native WordPress REST API at /wp-json/dpt/v1/prayertime', 'masjid-pwa-manager' ); ?></label><br>
				<label><input type="checkbox" name="legacy_static_mirror" <?php checked( ! empty( $settings['legacy_static_mirror'] ) ); ?>> <?php esc_html_e( 'Also mirror static JSON files to wp-content/legacy-prayer-api/prayertime/{today,month,year}.json (on save + daily cron)', 'masjid-pwa-manager' ); ?></label><br>
				<label><input type="checkbox" name="delete_data_on_uninstall" <?php checked( ! empty( $settings['delete_data_on_uninstall'] ) ); ?>> <?php esc_html_e( 'Delete plugin settings & revision history table on uninstall (uploaded PWAs & app-config JSONs are always preserved)', 'masjid-pwa-manager' ); ?></label>
			</p>
			<div class="mpwa-toolbar-group" style="margin-top:10px;">
				<a class="button" href="<?php echo esc_url( add_query_arg( 'filter', 'today', $rest_base ) ); ?>" target="_blank" rel="noopener noreferrer">Test ?filter=today ↗</a>
				<a class="button" href="<?php echo esc_url( add_query_arg( 'filter', 'month', $rest_base ) ); ?>" target="_blank" rel="noopener noreferrer">Test ?filter=month ↗</a>
				<a class="button" href="<?php echo esc_url( add_query_arg( 'filter', 'year', $rest_base ) ); ?>" target="_blank" rel="noopener noreferrer">Test ?filter=year ↗</a>
				<button type="button" class="button" id="mpwaRegenMirrorBtn">🔄 <?php esc_html_e( 'Regenerate Static Mirror Now', 'masjid-pwa-manager' ); ?></button>
			</div>
		</div>

		<!-- 3. Role-Based Access Control -->
		<div class="mpwa-card">
			<div class="mpwa-card-header">
				<h2>🔐 <?php esc_html_e( 'Role Permissions (Non-Admin Delegation)', 'masjid-pwa-manager' ); ?></h2>
			</div>
			<p class="description">
				<?php esc_html_e( 'Administrators always retain full access. Assign a user the dedicated "Masjid Schedule Manager" role in WP Admin -> Users, or grant capabilities to any existing role below:', 'masjid-pwa-manager' ); ?>
			</p>
			<table class="mpwa-rev-table">
				<thead>
					<tr>
						<th><?php esc_html_e( 'WordPress Role', 'masjid-pwa-manager' ); ?></th>
						<?php foreach ( $cap_labels as $cap_slug => $cap_label ) : ?>
							<th><?php echo esc_html( $cap_label ); ?></th>
						<?php endforeach; ?>
					</tr>
				</thead>
				<tbody>
					<?php foreach ( $role_mx as $r_slug => $r_info ) : ?>
						<tr>
							<td><strong><?php echo esc_html( $r_info['name'] ); ?></strong> <code><?php echo esc_html( $r_slug ); ?></code></td>
							<?php foreach ( $cap_labels as $cap_slug => $cap_label ) : ?>
								<td>
									<input type="checkbox"
										data-role-cap
										data-role="<?php echo esc_attr( $r_slug ); ?>"
										data-cap="<?php echo esc_attr( $cap_slug ); ?>"
										<?php checked( ! empty( $r_info['caps'][ $cap_slug ] ) ); ?>>
								</td>
							<?php endforeach; ?>
						</tr>
					<?php endforeach; ?>
				</tbody>
			</table>
		</div>
	</form>

	<!-- 4. Zero-Code Page Embeds -->
	<div class="mpwa-card">
		<div class="mpwa-card-header">
			<h2>🧩 <?php esc_html_e( 'Zero-Code WordPress Page Embeds (Shortcodes & Block)', 'masjid-pwa-manager' ); ?></h2>
		</div>
		<p class="description">
			<?php esc_html_e( 'Paste any shortcode into a WordPress Page, Post, or Elementor/Divi widget — or insert the "Masjid PWA Embed" block in Gutenberg with zero custom HTML.', 'masjid-pwa-manager' ); ?>
		</p>
		<div>
			<?php foreach ( $shortcodes as $code => $desc ) : ?>
				<div class="mpwa-shortcode-chip">
					<code><?php echo esc_html( $code ); ?></code>
					<span class="description"><?php echo esc_html( $desc ); ?></span>
					<button type="button" class="button button-small" data-copy-text="<?php echo esc_attr( $code ); ?>"><?php esc_html_e( 'Copy', 'masjid-pwa-manager' ); ?></button>
				</div>
			<?php endforeach; ?>
		</div>
	</div>

	<!-- 5. Server Diagnostics & Web Server Rules -->
	<div class="mpwa-card">
		<div class="mpwa-card-header">
			<h2>🩺 <?php esc_html_e( 'Server Diagnostics & Apache / Nginx Rules', 'masjid-pwa-manager' ); ?></h2>
			<div class="mpwa-toolbar-group">
				<button type="button" class="button" id="mpwaSyncHtaccessBtn">🔧 <?php esc_html_e( 'Re-sync .htaccess', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="button button-primary" id="mpwaRunSelfTestBtn">✅ <?php esc_html_e( 'Run Live URL Self-Test', 'masjid-pwa-manager' ); ?></button>
			</div>
		</div>

		<ul class="mpwa-meta-list">
			<li><strong>PHP:</strong> <?php echo esc_html( $diag['php_version'] ); ?> |
				<strong>Phar (.tar.gz):</strong> <?php echo $diag['phar_available'] ? '✅' : '❌'; ?> |
				<strong>ZipArchive (.zip):</strong> <?php echo $diag['zip_available'] ? '✅' : '❌'; ?> |
				<strong>Intl (Umm al-Qura Hijri):</strong> <?php echo $diag['intl_available'] ? '✅' : '⚠️ Fallback active'; ?>
			</li>
			<li><strong>Uploads Writable:</strong> <?php echo $diag['uploads_writable'] ? '✅' : '❌'; ?> |
				<strong>wp-content/app-config Writable:</strong> <?php echo $diag['app_config_writable'] ? '✅' : '❌'; ?> |
				<strong>Root .htaccess Writable:</strong> <?php echo $diag['root_htaccess_write'] ? '✅' : '❌'; ?> |
				<strong>Root Markers Active:</strong> <?php echo $diag['root_markers_present'] ? '✅' : '⚠️'; ?>
			</li>
			<li><strong>Upload Limit:</strong> <?php echo esc_html( $diag['upload_max_filesize'] ); ?> (post_max_size: <?php echo esc_html( $diag['post_max_size'] ); ?>) |
				<strong>Server:</strong> <?php echo esc_html( $diag['server_software'] ); ?>
			</li>
		</ul>

		<div id="mpwaSelfTestOutput"></div>

		<details style="margin-top:12px;">
			<summary style="cursor:pointer;font-weight:600;"><?php esc_html_e( 'Apache Root .htaccess Rules (auto-managed when writable)', 'masjid-pwa-manager' ); ?></summary>
			<pre class="mpwa-code-block" id="mpwaApacheSnippet"><?php echo esc_html( Masjid_PWA_Htaccess_Manager::get_apache_snippet() ); ?></pre>
		</details>

		<details style="margin-top:8px;">
			<summary style="cursor:pointer;font-weight:600;"><?php esc_html_e( 'Nginx Server Block Snippet (for Nginx hosts)', 'masjid-pwa-manager' ); ?></summary>
			<pre class="mpwa-code-block" id="mpwaNginxSnippet"><?php echo esc_html( Masjid_PWA_Htaccess_Manager::get_nginx_snippet() ); ?></pre>
		</details>
	</div>
</div>
