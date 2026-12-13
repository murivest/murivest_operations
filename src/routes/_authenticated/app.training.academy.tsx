// src/routes/_authenticated/app.training.academy.tsx
// Murivest Training Academy course page (/app/training/academy) —
// the modules-only course view. Dashboard metrics live on /app/training.
import { createFileRoute } from "@tanstack/react-router";

import { TrainingAcademyCoursePage } from "./app.training";

export const Route = createFileRoute("/_authenticated/app/training/academy")({
  component: TrainingAcademyCoursePage,
});
