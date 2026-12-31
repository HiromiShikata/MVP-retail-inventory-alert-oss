import type { Meta, StoryObj } from "@storybook/react";
import AlertsPresentation from "./index";
import { alert, product, store } from "../../../storyFixtures";
const meta = {
  title: "画面/アラート",
  component: AlertsPresentation,
} satisfies Meta<typeof AlertsPresentation>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    rows: [alert],
    products: [product],
    stores: [store],
    selected: alert,
    summary: { sellThroughRate: 0.68, crossRatio: 1.2, productsWithoutCostCount: 0 },
    onSelect: () => undefined,
    onUpdate: () => undefined,
    onCreateOrder: () => undefined,
    creatingOrderAlertIds: new Set(),
    onSavePrice: () => undefined,
    orderMessage: "",
    priceMessage: "",
    activeTab: "procurement",
    onAlertTabChange: () => undefined,
  },
};

export const Loading: StoryObj<typeof meta> = {
  args: {
    ...Default.args,
    loaded: false,
  },
};

export const PurchaseNow: StoryObj<typeof meta> = {
  args: {
    ...Default.args,
    listView: "purchase-now",
  },
};

export const CountsLoadedReferencesPending: StoryObj<typeof meta> = {
  args: {
    ...Default.args,
    loaded: true,
    referencesLoaded: false,
  },
};

export const CreatingOrder: StoryObj<typeof meta> = {
  args: {
    ...Default.args,
    creatingOrderAlertIds: new Set([alert.id]),
  },
};
