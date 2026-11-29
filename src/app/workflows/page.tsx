import TaskSearch from '@/components/TaskSearch';
import { catalog, computeCoverage } from '@/lib/catalog';

export default function HomePage() {
  const coverage = computeCoverage(catalog);
  const tasks = catalog.tasks.map(({ id, title, summary, synonyms, approaches }) => ({
    id,
    title,
    summary,
    synonyms,
    approachCount: approaches.length,
  }));

  return (
    <>
      <h1>Choose AI tools by task, cost, and setup effort</h1>
      <p className="lede">
        Describe the job you need done. Compare the approaches tools offer, the credits a workload uses, the plan it
        needs, and the steps you still own.
      </p>

      <section aria-labelledby="coverage-heading" className="coverage">
        <h2 id="coverage-heading" className="visually-hidden">
          Coverage
        </h2>
        <p className="coverage-count" data-testid="reviewed-count">
          {coverage.reviewedTools} reviewed {coverage.reviewedTools === 1 ? 'tool' : 'tools'}
        </p>
        <p className="muted small">
          {coverage.reviewedTools > 0 && coverage.latestReviewDate
            ? `Pricing checked against vendor documentation on ${coverage.latestReviewDate}. ` +
              `${coverage.liveTestedTools} live-tested so far.`
            : 'No tools have reviewed pricing yet. Figures shown are illustrative.'}
        </p>
      </section>

      <TaskSearch tasks={tasks} />
    </>
  );
}
