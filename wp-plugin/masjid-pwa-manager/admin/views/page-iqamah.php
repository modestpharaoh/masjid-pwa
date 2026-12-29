<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}
$public_url = Masjid_PWA_Config_Store::public_url( Masjid_PWA_Config_Store::TYPE_IQAMAH );
?>
<div class="wrap mpwa-wrap">
	<div class="mpwa-header">
		<h1>🕌 <?php esc_html_e( 'Iqamah Schedule Manager', 'masjid-pwa-manager' ); ?></h1>
		<div class="mpwa-toolbar-group">
			<a class="button" href="<?php echo esc_url( $public_url ); ?>" target="_blank" rel="noopener noreferrer">
				🔗 <?php esc_html_e( 'Open Live iqamah-settings.json ↗', 'masjid-pwa-manager' ); ?>
			</a>
			<button type="button" class="button button-primary" id="mpwaSaveIqamahBtn">
				💾 <?php esc_html_e( 'Save & Publish Schedule', 'masjid-pwa-manager' ); ?>
			</button>
		</div>
	</div>

	<div id="mpwaIqamahNotice" style="display:none;"></div>

	<!-- Live Prayer Preview Calculator -->
	<div class="mpwa-preview-box">
		<div class="mpwa-toolbar" style="margin-bottom:0;">
			<div>
				<strong>🧪 <?php esc_html_e( 'Live Prayer Preview Calculator', 'masjid-pwa-manager' ); ?></strong>
				<span class="description" style="margin-left:6px;"><?php esc_html_e( 'Test any date against your current (even unsaved) rules before publishing.', 'masjid-pwa-manager' ); ?></span>
			</div>
			<div class="mpwa-toolbar-group">
				<input type="date" id="mpwaPreviewDate">
				<button type="button" class="button" id="mpwaRunPreviewBtn"><?php esc_html_e( 'Preview Date', 'masjid-pwa-manager' ); ?></button>
			</div>
		</div>
		<div id="mpwaPreviewResult"></div>
	</div>

	<div class="mpwa-card">
		<div class="mpwa-toolbar">
			<div class="mpwa-tabs" role="tablist">
				<button type="button" class="mpwa-tab-btn active" data-iqamah-tab="visual"><?php esc_html_e( 'Visual Editor', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="mpwa-tab-btn" data-iqamah-tab="json"><?php esc_html_e( 'Raw JSON', 'masjid-pwa-manager' ); ?></button>
			</div>
			<div class="mpwa-toolbar-group">
				<button type="button" class="button" id="mpwaAddIqamahRuleBtn">+ <?php esc_html_e( 'Add Rule', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="button" id="mpwaExpandAllIqamahBtn"><?php esc_html_e( 'Expand All', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="button" id="mpwaCollapseAllIqamahBtn"><?php esc_html_e( 'Collapse All', 'masjid-pwa-manager' ); ?></button>
				<button type="button" class="button" id="mpwaSortIqamahBtn">↕ <?php esc_html_e( 'Sort by Date', 'masjid-pwa-manager' ); ?></button>
				<label class="button" style="margin:0;">
					📥 <?php esc_html_e( 'Import JSON', 'masjid-pwa-manager' ); ?>
					<input type="file" id="mpwaImportIqamahFile" accept=".json,application/json" style="display:none;">
				</label>
				<button type="button" class="button" id="mpwaExportIqamahBtn">📤 <?php esc_html_e( 'Export JSON', 'masjid-pwa-manager' ); ?></button>
			</div>
		</div>

		<p class="description" id="mpwaIqamahMeta"></p>

		<div id="mpwaIqamahVisualPane">
			<div id="mpwaIqamahCards"></div>
		</div>

		<div id="mpwaIqamahJsonPane" style="display:none;">
			<textarea id="mpwaIqamahJsonText" class="mpwa-json-textarea" spellcheck="false"></textarea>
			<p class="description"><?php esc_html_e( 'Switching back to Visual Editor or clicking Save validates your JSON automatically.', 'masjid-pwa-manager' ); ?></p>
		</div>

		<div class="mpwa-toolbar" style="margin-top:16px;margin-bottom:0;">
			<input type="text" id="mpwaIqamahSummary" placeholder="<?php esc_attr_e( 'Optional change note (e.g., Added Ramadan 2027 schedule)', 'masjid-pwa-manager' ); ?>" style="flex:1;min-width:260px;">
			<button type="button" class="button button-primary" id="mpwaSaveIqamahBtnBottom">💾 <?php esc_html_e( 'Save & Publish Schedule', 'masjid-pwa-manager' ); ?></button>
		</div>
	</div>

	<div class="mpwa-card">
		<div class="mpwa-card-header">
			<h2>🕒 <?php esc_html_e( 'Revision History (Last 20 Saves)', 'masjid-pwa-manager' ); ?></h2>
		</div>
		<div id="mpwaIqamahRevisions"></div>
	</div>
</div>
