import { createPetPlaygroundControlPanelImagePickerDemo } from './pet-playground-control-panel-image-picker-demo-shared';

export const petPlaygroundControlPanelImagePickerDrillInDemo =
	createPetPlaygroundControlPanelImagePickerDemo({
		id: 'control-panel-image-picker-drill-in',
		label: '控制面板选图 / 下钻式',
		description:
			'总览 → 状态组详情 → 选图子页面。用它判断多走一步，是否值得换来更聚焦的控制面板选图流程。',
		pattern: 'drill-in',
	});
