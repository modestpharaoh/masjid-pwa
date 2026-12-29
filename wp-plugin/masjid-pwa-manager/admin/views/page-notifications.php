<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}
$public_url = Masjid_PWA_Config_Store::public_url( Masjid_PWA_Config_Store::TYPE_NOTIFICATIONS );
?>
<div class="wrap mpwa-wrap">
	<div class="mpwa-header">
		<h1>📢 <?php esc_html_e( 'Announcements & Notifications Manager', 'masjid-pwa-manager' ); ?></h1>
		<div class="mpwa-toolbar-group">
			<a class="button" href="<?php echo esc_url( $public_url ); ?>" target="_blank" rel="noopener noreferrer">
				🔗 <?php esc_html_e( 'Open Live notifications.json ↗', 'masjid-pwa-manager' ); ?>
			</a>
			<button type="button" class="button button-primary" id="mpwaSaveNotifsBtn">
				💾 <?php esc_html_e( 'Save & Publish Announcements', 'masjid-pwa-manager' ); ?>
			</button>
		</div>
	</div>

	<div id="mpwaNotifsNotice" style="display:none;"></div>

	<div class="mpwa-card">
		<div class="mpwa-toolbar">
			<div class="mpwa-toolbar-group">
				<div class="mpwa-tabs" role="tablist">
					<button type="button" class="mpwa-tab-btn active" data-notifs-tab="visual"><?php esc_html_e( 'Visual Editor', 'masjid-pwa-manager' ); ?></button>
					<button type="button" class="mpwa-tab-btn" data-notifs-tab="json"><?php esc_html_e( 'Raw JSON', 'masjid-pwa-manager' ); ?></button>
				</div>
				<select id="mpwaNotifsFilter" aria-label="<?php esc_attr_e( 'Filter by status', 'masjid-pwa-manager' ); ?>">
					<option value="all"><?php esc_html_e( 'All Statuses', 'masjid-pwa-manager' ); ?></option>
					<option value="active"><?php esc_html_e( 'Active Today', 'masjid-pwa-manager' ); ?></option>
					<option value="scheduled"><?php esc_html_e( 'Scheduled (Future)', 'masjid-pwa-manager' ); ?></option>
					<option value="expired"><?php esc_html_e( 'Expired', 'masjid-pwa-manager' ); ?></option>
				</select>
			</div>
			<div class="mpwa-toolbar-group">
				<button type="button" class="button" id="mpwaAddNotifBtn">+ <?php esc_html_e( 'Add Announcement', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="button" id="mpwaExpandAllNotifsBtn"><?php esc_html_e( 'Expand All', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="button" id="mpwaCollapseAllNotifsBtn"><?php esc_html_e( 'Collapse All', 'masjid-pwa-manager' ); ?></button>
				<label class="button" style="margin:0;">
					📥 <?php esc_html_e( 'Import JSON', 'masjid-pwa-manager' ); ?>
					<input type="file" id="mpwaImportNotifsFile" accept=".json,application/json" style="display:none;">
				</label>
				<button type="button" class="button" id="mpwaExportNotifsBtn">📤 <?php esc_html_e( 'Export JSON', 'masjid-pwa-manager' ); ?></button>
			</div>
		</div>

		<p class="description" id="mpwaNotifsMeta"></p>

		<div id="mpwaNotifsVisualPane">
			<div id="mpwaNotifsCards"></div>
		</div>

		<div id="mpwaNotifsJsonPane" style="display:none;">
			<textarea id="mpwaNotifsJsonText" class="mpwa-json-textarea" spellcheck="false"></textarea>
		</div>

		<div class="mpwa-toolbar" style="margin-top:16px;margin-bottom:0;">
			<input type="text" id="mpwaNotifsSummary" placeholder="<?php esc_attr_e( 'Optional change note (e.g., Added Eid prayer announcement)', 'masjid-pwa-manager' ); ?>" style="flex:1;min-width:260px;">
			<button type="button" class="button button-primary" id="mpwaSaveNotifsBtnBottom">💾 <?php esc_html_e( 'Save & Publish Announcements', 'masjid-pwa-manager' ); ?></button>
		</div>
	</div>

	<div class="mpwa-card">
		<div class="mpwa-card-header">
			<h2>🕒 <?php esc_html_e( 'Revision History (Last 20 Saves)', 'masjid-pwa-manager' ); ?></h2>
		</div>
		<div id="mpwaNotifsRevisions"></div>
	</div>
</div>
