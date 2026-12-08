import { readEnum, readText } from './values.ts';
import { createWebFilePicker, createWebTextControl } from '@proto.ui/module-text-control/web';
import { createWebImageView } from '@proto.ui/module-image-view/web';

export const createTextControl = (containEvents = false) =>
  createWebTextControl(containEvents, readText);
export const createImageView = () => createWebImageView(readEnum);
export const createFilePicker = (containEvents = false) =>
  createWebFilePicker(containEvents, readText);
