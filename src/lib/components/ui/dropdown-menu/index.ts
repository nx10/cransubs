import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';
import Content from './dropdown-menu-content.svelte';
import Item from './dropdown-menu-item.svelte';

const Root = DropdownMenuPrimitive.Root;
const Trigger = DropdownMenuPrimitive.Trigger;
const Portal = DropdownMenuPrimitive.Portal;

export {
	Root,
	Trigger,
	Portal,
	Content,
	Item,
	//
	Root as DropdownMenu,
	Trigger as DropdownMenuTrigger,
	Portal as DropdownMenuPortal,
	Content as DropdownMenuContent,
	Item as DropdownMenuItem
};
