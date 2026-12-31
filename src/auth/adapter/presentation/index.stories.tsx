import type { Meta, StoryObj } from "@storybook/react";
import LoginForm from "./index";

const meta = { title: "auth/LoginForm", component: LoginForm } satisfies Meta<typeof LoginForm>;
export default meta;

export const Default: StoryObj<typeof meta> = { args: { errorMessage: null, submitting: false, onSubmit: () => undefined } };
export const WithError: StoryObj<typeof meta> = { args: { errorMessage: "ログインできません", submitting: false, onSubmit: () => undefined } };
export const Submitting: StoryObj<typeof meta> = { args: { errorMessage: null, submitting: true, onSubmit: () => undefined } };
