(function (blocks, element, blockEditor, components) {
    'use strict';

    var el = element.createElement;
    var InspectorControls = blockEditor.InspectorControls;
    var useBlockProps = blockEditor.useBlockProps;
    var PanelBody = components.PanelBody;
    var SelectControl = components.SelectControl;
    var TextControl = components.TextControl;
    var ToggleControl = components.ToggleControl;

    var blockData = window.masjidPwaBlockData || { views: [{ value: 'today', label: 'Today Prayer Schedule' }], prodUrl: '/', devUrl: '/' };

    blocks.registerBlockType('masjid-pwa/embed', {
        title: 'Masjid PWA Embed',
        description: 'Embed the live Masjid PWA or Today Prayer Schedule with zero custom HTML.',
        icon: 'calendar-alt',
        category: 'widgets',
        attributes: {
            view: { type: 'string', default: 'today' },
            slot: { type: 'string', default: 'prod' },
            height: { type: 'string', default: '75vh' },
            minHeight: { type: 'string', default: '680px' },
            radius: { type: 'string', default: '12px' },
            openButton: { type: 'boolean', default: false },
            title: { type: 'string', default: '' }
        },
        edit: function (props) {
            var attrs = props.attributes;
            var setAttributes = props.setAttributes;
            var blockProps = useBlockProps ? useBlockProps() : {};
            var activeView = blockData.views.find(function (v) { return v.value === attrs.view; }) || blockData.views[0];
            var slotUrl = attrs.slot === 'dev' ? blockData.devUrl : blockData.prodUrl;

            return el(
                element.Fragment,
                null,
                el(
                    InspectorControls,
                    null,
                    el(
                        PanelBody,
                        { title: 'Masjid PWA Embed Settings', initialOpen: true },
                        el(SelectControl, {
                            label: 'PWA View',
                            value: attrs.view,
                            options: blockData.views,
                            onChange: function (val) { setAttributes({ view: val }); }
                        }),
                        el(SelectControl, {
                            label: 'Deployment Slot',
                            value: attrs.slot,
                            options: [
                                { value: 'prod', label: 'Production (Recommended)' },
                                { value: 'dev', label: 'Development / Staging' }
                            ],
                            onChange: function (val) { setAttributes({ slot: val }); }
                        }),
                        el(TextControl, {
                            label: 'Height',
                            value: attrs.height,
                            help: 'CSS length e.g. 75vh, 800px',
                            onChange: function (val) { setAttributes({ height: val }); }
                        }),
                        el(TextControl, {
                            label: 'Minimum Height',
                            value: attrs.minHeight,
                            help: 'CSS length e.g. 680px',
                            onChange: function (val) { setAttributes({ minHeight: val }); }
                        }),
                        el(TextControl, {
                            label: 'Border Radius',
                            value: attrs.radius,
                            help: 'e.g. 12px or 0px',
                            onChange: function (val) { setAttributes({ radius: val }); }
                        }),
                        el(ToggleControl, {
                            label: 'Show "Open Full App" Button',
                            checked: !!attrs.openButton,
                            onChange: function (val) { setAttributes({ openButton: !!val }); }
                        }),
                        el(TextControl, {
                            label: 'Iframe Title (Optional)',
                            value: attrs.title,
                            onChange: function (val) { setAttributes({ title: val }); }
                        })
                    )
                ),
                el(
                    'div',
                    Object.assign({}, blockProps, {
                        style: {
                            padding: '22px',
                            border: '2px dashed #10b981',
                            borderRadius: '12px',
                            background: '#f0fdf4',
                            color: '#064e3b',
                            textAlign: 'center'
                        }
                    }),
                    el('div', { style: { fontSize: '20px', fontWeight: 700, marginBottom: '6px' } }, '🕌 Masjid PWA — ' + (activeView ? activeView.label : attrs.view)),
                    el('div', { style: { fontSize: '13px', opacity: 0.85 } }, 'Slot: ' + attrs.slot.toUpperCase() + ' (' + slotUrl + ') · Height: ' + attrs.height + ' (min ' + attrs.minHeight + ')'),
                    el('div', { style: { fontSize: '12px', marginTop: '8px', opacity: 0.7 } }, 'Preview the published page to interact with the live iframe.')
                )
            );
        },
        save: function () {
            return null; // Dynamic PHP render_callback
        }
    });
})(window.wp.blocks, window.wp.element, window.wp.blockEditor, window.wp.components);
