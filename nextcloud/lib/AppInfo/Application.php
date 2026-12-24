<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\AppInfo;

use OCP\AppFramework\App;

class Application extends App {
	public const APP_ID = 'home_electrical_plans';

	public function __construct(array $urlParams = []) {
		parent::__construct(self::APP_ID, $urlParams);
	}
}
