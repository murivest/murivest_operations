import { createFileRoute } from "@tanstack/react-router";

import { InterviewAccelerator } from "@/lib/interview/InterviewAccelerator";

export const Route = createFileRoute("/interview-accelerator")({
  head: () => ({
    meta: [
      { title: "Murivest Interview Accelerator — Candidate Assessment" },
      {
        name: "description",
        content:
          "A 20-minute, 100-question screening assessment for candidates applying to join Murivest Group Ltd. No account needed — answer on your laptop and submit.",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600&family=Jost:wght@400;500;600&display=swap",
      },
    ],
  }),
  component: InterviewAcceleratorPage,
});

function InterviewAcceleratorPage() {
  return <InterviewAccelerator />;
}
