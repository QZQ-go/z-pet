import { createPetPlaygroundControlPanelImagePickerDemo } from './pet-playground-control-panel-image-picker-demo-shared';

export const petPlaygroundControlPanelImagePickerSideSlideDemo =
	createPetPlaygroundControlPanelImagePickerDemo({
		id: 'control-panel-image-picker-side-slide',
		label: '控制面板选图 / 侧滑式',
		description:
			'总览 → 状态组详情，并从右侧滑出选图面板。用它比较相较下钻式，是否更适合更快浏览槽位候选。',
		pattern: 'side-slide',
	});
