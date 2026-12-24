<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Direct;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\Files\IMimeTypeLoader;
use OCP\Migration\IOutput;
use OCP\Migration\IRepairStep;

/** The plans that are there already get their file type too (Listener.php). */
class Known implements IRepairStep {
	public function __construct(
		private IMimeTypeLoader $types,
	) {
	}

	public function getName(): string {
		return 'Set the file type of plans';
	}

	public function run(IOutput $output): void {
		$this->types->updateFilecache(substr(Application::EXT, 1), $this->types->getId(Application::MIME));
	}
}
