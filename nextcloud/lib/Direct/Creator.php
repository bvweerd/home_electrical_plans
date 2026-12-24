<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Direct;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\App\IAppManager;
use OCP\DirectEditing\ACreateEmpty;
use OCP\Files\File;
use OCP\IL10N;

/** A new plan from the Nextcloud app on a phone: the empty one that tools/nextcloud.mjs put in the package, with the name of the file. */
class Creator extends ACreateEmpty {
	public function __construct(
		private IL10N $l,
		private IAppManager $apps,
	) {
	}

	public function getId(): string {
		return Application::APP_ID;
	}

	public function getName(): string {
		return $this->l->t(Application::NEW);
	}

	public function getExtension(): string {
		return substr(Application::EXT, 1);
	}

	public function getMimetype(): string {
		return Application::MIME;
	}

	public function create(File $file, ?string $creatorId = null, ?string $templateId = null): void {
		$plan = json_decode((string)file_get_contents($this->apps->getAppPath(Application::APP_ID) . '/web/new.json'), false, 512, JSON_THROW_ON_ERROR);
		$name = $file->getName();
		$plan->name = str_ends_with($name, Application::EXT) ? substr($name, 0, -strlen(Application::EXT)) : $name;
		$file->putContent(json_encode($plan, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION));
	}
}
